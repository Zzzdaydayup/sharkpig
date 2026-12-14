import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIGHT_ACTIONS, FIGHT_CONFIG, FIGHT_EVENTS, FIGHT_NUMBERS,
  bestKey, bossActionPool, chargeDamage, chaseDamage, chooseBossAction,
  comboMultiplier, fightConfig, initialFightState, isPerfectCharge,
  isPerfectParry, moleHitDamage, pickBossAction, potBonus, punchDamage, rankFor,
  resetFightState, runScore,
} from '../../core/fight.js';

test('模式配置：老七拳/乐恩脚 × 纯揍/BOSS 都有明确且不同的规则', () => {
  assert.equal(fightConfig('fist', 'pure').ai, false);
  assert.equal(fightConfig('fist', 'pure').threat, false);
  assert.equal(fightConfig('fist', 'pure').target, 2000);
  assert.equal(fightConfig('fist', 'boss').ai, true);
  assert.equal(fightConfig('fist', 'boss').target, 3800);
  assert.equal(fightConfig('kick', 'pure').kickMax, 3);
  assert.equal(fightConfig('kick', 'pure').potGoal, 0, '纯揍版还是踢满 3 脚，不玩金锅');
  assert.equal(fightConfig('kick', 'boss').ai, true, '乐恩脚 BOSS 版必须有威胁，不能只是换个标题');
  assert.equal(fightConfig('kick', 'boss').threat, true);
  assert.equal(fightConfig('kick', 'boss').kickMax, 0, '金锅模式不限踢击次数，踢空继续');
  assert.equal(fightConfig('kick', 'boss').potGoal, 3, '进 3 锅上菜才算赢');
  assert.ok(fightConfig('kick', 'boss').scoreMul > fightConfig('kick', 'pure').scoreMul);
  assert.equal(fightConfig('???', '???').mode, 'fist', '坏参数回落，不让引擎崩');
});

test('一局初值：BOSS 有心/倒计时；纯揍没有倒计时与威胁', () => {
  const boss = initialFightState({ mode: 'fist', variant: 'boss' });
  assert.equal(boss.hearts, 3);
  assert.equal(boss.heartMax, 3);
  assert.equal(boss.winDmg, 3800);
  assert.ok(Number.isFinite(boss.nextMole));
  assert.ok(Number.isFinite(boss.nextShell));
  assert.equal(boss.bs.state, 'idle');

  const pure = initialFightState({ mode: 'fist', variant: 'pure' });
  assert.equal(pure.hearts, 0);
  assert.equal(pure.nextMole, Infinity);
  assert.equal(pure.nextShell, Infinity);
  assert.equal(pure.winDmg, 2000);
  assert.equal(pure.scoreMul, 1);

  const kickBoss = initialFightState({ mode: 'kick', variant: 'boss' });
  assert.equal(kickBoss.hearts, 3);
  assert.equal(kickBoss.kickMax, 0);
  assert.equal(kickBoss.pot, null);
  assert.equal(kickBoss.pots, 0);
  assert.equal(kickBoss.potGoal, 3);
  assert.equal(kickBoss.potMisses, 0);
  assert.equal(kickBoss.kickPending, 0);
});

test('resetFightState：上一局的地鼠/弹飞/弹道/倒计时/蓄力全部清掉', () => {
  const s = initialFightState({ mode: 'fist', variant: 'boss' });
  s.mole = { x: 10, y: 20, hits: 3 };
  s.bouncing = { vx: 700, vy: -400, bounces: 2 };
  s.proj.push({ mode: 'throw', x: 1, y: 2 });
  s.bs.state = 'mole';
  s.bs.atkCd = 0;
  s.bs.lastAct = 'attack';
  s.holdCharging = true;
  s.charge = 0.7;
  s.charging = true;
  s.nextMole = 0.2;
  s.nextShell = 0.1;
  s.pos.x = 999;
  s.pos.y = 888;
  s.pos.rot = 45;
  s.pos.flying = true;
  s.kicks = 2;
  s.score = 1200;
  s.ended = true;
  s.won = true;
  s.pot = { x: 500, y: 800, r: 80 };
  s.pots = 2;
  s.potMisses = 1;
  s.kickPending = 456;

  resetFightState(s, { mode: 'kick', variant: 'boss' });

  assert.equal(s.mode, 'kick');
  assert.equal(s.variant, 'boss');
  assert.equal(s.mole, null, '幽灵地鼠必须清掉');
  assert.equal(s.bouncing, null, '上一局打飞的物理必须清掉');
  assert.equal(s.proj.length, 0);
  assert.equal(s.bs.state, 'idle');
  assert.equal(s.bs.lastAct, '');
  assert.equal(s.holdCharging, false);
  assert.equal(s.charge, 0);
  assert.equal(s.charging, false);
  assert.equal(s.ended, false);
  assert.equal(s.won, false);
  assert.equal(s.kicks, 0);
  assert.equal(s.kickMax, 0, '金锅模式没有踢击次数上限');
  assert.equal(s.pot, null, '上一锅的目标必须清掉，不能带着旧锅开新局');
  assert.equal(s.pots, 0);
  assert.equal(s.potGoal, 3);
  assert.equal(s.potMisses, 0);
  assert.equal(s.kickPending, 0, '未结算的踢技分不能跨局泄漏');
  assert.equal(s.score, 0);
  assert.equal(s.pos.x, 0);
  assert.equal(s.pos.y, 0);
  assert.equal(s.pos.rot, 0);
  assert.equal(s.pos.flying, false);
  assert.equal(s.nextMole, 20);
  assert.ok(s.hearts === 3 && s.heartMax === 3);
});

test('伤害公式：连击倍率封顶 ×1.6；蓄力完美 +70；双倍/破防/地鼠/追打', () => {
  assert.equal(comboMultiplier(0), 1);
  assert.ok(Math.abs(comboMultiplier(10) - 1.6) < 1e-12);
  assert.equal(comboMultiplier(999), 1.6);
  assert.equal(comboMultiplier(-5), 1);
  assert.equal(comboMultiplier('x'), 1);

  assert.equal(punchDamage(0, () => 0), 10);
  assert.equal(punchDamage(1, () => 0), 11, '第 1 连击已经吃 ×1.06');
  assert.equal(punchDamage(1, () => 1), 15);
  assert.equal(punchDamage(10, () => 0, { dmgBoost: true, stagger: true }), Math.round(10 * 1.6 * 2 * 2));
  assert.equal(punchDamage(0, () => 0, { damageMul: 0 }), 10, '非法倍率不把伤害变 0');

  assert.equal(chargeDamage(0.75, false), Math.round(48 + 0.75 * 90));
  assert.equal(chargeDamage(0.75, true), Math.round(48 + 0.75 * 90 + 70));
  assert.equal(isPerfectCharge(0.5999), false);
  assert.equal(isPerfectCharge(0.6), true);
  assert.equal(isPerfectCharge(0.9), true);
  assert.equal(isPerfectCharge(0.9001), false);

  assert.equal(moleHitDamage(0), 26);
  assert.equal(moleHitDamage(24), 50);
  assert.equal(moleHitDamage(999), 50);
  assert.equal(chaseDamage(0), 10);
  assert.equal(chaseDamage(8), 26);
  assert.equal(chaseDamage(99), 30);
  assert.equal(isPerfectParry(100, 100), false);
  assert.equal(isPerfectParry(31, 100), true);
  assert.equal(isPerfectParry(-1, 100), false);
  assert.equal(isPerfectParry(10, 0), false);
});

test('得分与评级：纯揍版打赢至少 B、蓄力收尾可 A/S；Boss 版按各自门槛；最高分按模式+版本隔离', () => {
  const pure = { mode: 'fist', variant: 'pure', dmg: 2012, deflects: 0, breaks: 0, won: true, wave: 1 };
  assert.equal(runScore(pure), 2112);
  assert.equal(rankFor('fist', 'pure', 2112), 'B', '普通连点收尾是 B，不是 C，也不是永远 S');
  assert.equal(rankFor('fist', 'pure', 2149), 'B');
  assert.equal(rankFor('fist', 'pure', 2150), 'A');
  assert.equal(rankFor('fist', 'pure', 2249), 'A');
  assert.equal(rankFor('fist', 'pure', 2250), 'S');

  const boss = { mode: 'fist', variant: 'boss', dmg: 3800, deflects: 5, breaks: 2, won: true, wave: 3 };
  assert.equal(runScore(boss), Math.round((3800 + 5 * 30 + 2 * 60 + 300) * 1.4));
  assert.equal(rankFor('fist', 'boss', 6499), 'A');
  assert.equal(rankFor('fist', 'boss', 6500), 'S');
  assert.equal(rankFor('kick', 'pure', 449), 'C');
  assert.equal(rankFor('kick', 'pure', 450), 'B');
  assert.equal(rankFor('kick', 'pure', 850), 'A');
  assert.equal(rankFor('kick', 'pure', 1200), 'S');

  // 乐恩脚的分数乘 BOSS 倍率；纯揍不乘
  assert.equal(runScore({ mode: 'kick', variant: 'boss', score: 1000 }), 1400);
  assert.equal(runScore({ mode: 'kick', variant: 'pure', score: 1000 }), 1000);
  assert.equal(runScore({ mode: 'kick', variant: 'boss', score: 123.4 }), 173, '踢技小数先乘倍率再取整');
  assert.equal(runScore({ mode: 'kick', variant: 'pure', score: 123.4 }), 123);
  assert.ok(Number.isInteger(runScore({ mode: 'kick', variant: 'boss', score: 4886.1 })));

  // 金锅大满贯的进锅奖励：底分 + 一杆上菜 + 不沾墙；评级 B/A/S 都用胜局可得区间
  assert.equal(potBonus(false, false), 500);
  assert.equal(potBonus(true, false), 800);
  assert.equal(potBonus(false, true), 700);
  assert.equal(potBonus(true, true), 1000);
  for (const win of [2900, 5200, 7000]) {
    assert.notEqual(rankFor('kick', 'boss', win), 'C', '金锅模式打赢不应掉到 C');
  }
  assert.equal(rankFor('kick', 'boss', 2899), 'C');
  assert.equal(rankFor('kick', 'boss', 2900), 'B');
  assert.equal(rankFor('kick', 'boss', 5199), 'B');
  assert.equal(rankFor('kick', 'boss', 5200), 'A');
  assert.equal(rankFor('kick', 'boss', 6999), 'A');
  assert.equal(rankFor('kick', 'boss', 7000), 'S');

  const keys = new Set([
    bestKey('fist', 'pure'), bestKey('fist', 'boss'),
    bestKey('kick', 'pure'), bestKey('kick', 'boss'),
  ]);
  assert.equal(keys.size, 4, '四个模式组合必须各存各的最高分');
  assert.equal(bestKey('fist', 'boss'), 'spg-fight-best-v2-fist-boss');
  assert.equal(bestKey('???', '???'), 'spg-fight-best-v2-fist-boss');
});

test('Boss 权重池：纯揍只会走；BOSS 有出招/格挡/瞬移；玩家蓄力会改变权重', () => {
  assert.deepEqual(bossActionPool({ mode: 'fist', variant: 'pure' }), [{ kind: 'walk', weight: 1 }]);
  assert.deepEqual(bossActionPool({ mode: 'kick', variant: 'pure' }), [{ kind: 'walk', weight: 1 }]);

  const base = bossActionPool({
    mode: 'fist', variant: 'boss', combo: 2,
    atkCd: 0, blkCd: 0, tpCd: 0,
  });
  const kinds = new Set(base.map((x) => x.kind));
  assert.deepEqual([...kinds].sort(), ['attack', 'block', 'teleport', 'walk']);

  const kick = bossActionPool({
    mode: 'kick', variant: 'boss', combo: 9,
    atkCd: 0, blkCd: 0, tpCd: 0,
  });
  assert.equal(kick.some((x) => x.kind === 'block'), false, '乐恩脚没有格挡/缩壳，不该进池子');

  const noAttack = bossActionPool({
    mode: 'fist', variant: 'boss', combo: 2,
    atkCd: 0.5, blkCd: 4, tpCd: 3,
  });
  assert.equal(noAttack.some((x) => x.kind === 'attack'), false, '出招冷却没好就不能出招');
  assert.equal(noAttack.some((x) => x.kind === 'teleport'), false, '瞬移冷却没好就不能瞬移');

  const attackWeight = (input) => bossActionPool(input).find((x) => x.kind === 'attack').weight;
  assert.ok(attackWeight({ mode: 'fist', variant: 'boss', atkCd: 0, combo: 0, charging: true })
    < attackWeight({ mode: 'fist', variant: 'boss', atkCd: 0, combo: 0, charging: false }), '玩家蓄力时更少打断');
  assert.ok(attackWeight({ mode: 'fist', variant: 'boss', atkCd: 0, combo: 0, angry: true })
    > attackWeight({ mode: 'fist', variant: 'boss', atkCd: 0, combo: 0, angry: false }), '老被格挡会恼火');
  assert.ok(attackWeight({ mode: 'fist', variant: 'boss', atkCd: 0, combo: 0, idlePlayer: true })
    > attackWeight({ mode: 'fist', variant: 'boss', atkCd: 0, combo: 0, idlePlayer: false }), '玩家停手会更主动');

  const mem = bossActionPool({ mode: 'fist', variant: 'boss', combo: 0, atkCd: 0, lastAct: 'attack' });
  assert.ok(mem.find((x) => x.kind === 'attack').weight < 3, '同一动作不连做出的折减生效');
});

test('加权抽取：roll 决定结果；空池/坏权重有兜底', () => {
  const pool = [{ kind: 'a', weight: 1 }, { kind: 'b', weight: 3 }];
  assert.equal(pickBossAction(pool, 0), 'a');
  assert.equal(pickBossAction(pool, 0.24), 'a');
  assert.equal(pickBossAction(pool, 0.26), 'b');
  assert.equal(pickBossAction(pool, 0.9999), 'b');
  assert.equal(pickBossAction([], 0.5), 'walk');
  assert.equal(pickBossAction([{ kind: 'x', weight: 0 }, { kind: 'y', weight: 0 }], 0.5), 'y');
  assert.equal(chooseBossAction({ mode: 'fist', variant: 'pure' }, 0.99), 'walk');
});

test('常量/动作名是引擎与素材之间的契约，不能悄悄改名', () => {
  for (const key of ['walk', 'block', 'hurt', 'attack', 'windup', 'stagger', 'shell', 'tumble', 'getup', 'peek']) {
    assert.match(FIGHT_ACTIONS[key], /^fight-/, key + ' 必须映射到 fight-* 动作');
  }
  assert.equal(FIGHT_ACTIONS.idle, 'idle');
  assert.equal(FIGHT_ACTIONS.ko, '状态-昏迷-循环');
  assert.equal(FIGHT_EVENTS.launchThreshold, 450);
  assert.equal(FIGHT_NUMBERS.staggerDuration, 2.2);
  assert.equal(FIGHT_CONFIG.fist.pure.target, 2000);
});
