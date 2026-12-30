import {setTimeout as sleep} from 'node:timers/promises';

export async function playFight({page, menu, at, check, shot, until, calls, pet}) {
  const debug = () => page.evaluate(() => window.__spgFight?.debug());
  const click = async (d) => {
    const {hit} = d || await debug();
    await page.mouse.click(hit.x,hit.y);
  };
  const button = act => at('[data-fg-act="' + act + '"]:visible').first();
  const select = value => at('[data-fg-value="' + value + '"]').click();
  await (await menu('打鲨猪')).click();
  await at('[data-spg-fight-layer]').waitFor();
  await click();
  const boss = await debug();
  check(boss.aiStarted && boss.dmg > 0 && boss.hearts === 3, '拳 BOSS 实际点击开始战斗');
  await select('pure');
  check((await debug()).dmg === 0, '切换模式清空上一局');
  for (let i = 0; i < 7; i++) {
    const d = await debug();
    if (d.ended) break;
    await click(d); await sleep(105);
    await click(); await sleep(105);
    const {hit} = await debug();
    await page.mouse.move(hit.x, hit.y);
    await page.mouse.down();
    await until(debug, x=>x.charge >= .65 || x.ended, '完美蓄力', 2200, 12);
    await page.mouse.up();
    if (!i) {
      const burst = await debug();
      check(burst.starHits === 1 && burst.stars === 0 && burst.dmg > 340, '第三拳长按命中金区，仅消耗一次三星');
      await shot('fist');
    }
    await sleep(145);
  }
  await button('again').waitFor();
  const won = await debug();
  check(won.won && won.starHits > 0 && won.best === won.score, '老七拳通关、战绩和最高分');
  await button('again').click();
  const fresh = await debug();
  check(!fresh.dmg && !fresh.starHits && !fresh.stars && fresh.best === won.score, '重开保留记录并清空蓄力');
  await select('kick');
  const aim = await debug();
  check(aim.variant === 'pure' && aim.ring?.points === 100, '乐恩脚首个星环');
  await page.mouse.move(aim.hit.x, aim.hit.y);
  await page.mouse.down();
  // Slight lift offsets gravity. Only mouse events control charge and flight.
  await page.mouse.move(aim.ring.x, aim.ring.y - 58);
  await shot('kick');
  await until(debug,x=>x.shotPreview?.aligned && x.aim.meter > .8,'踢击蓄力',3200,10);
  await page.mouse.up();
  const first = await until(debug,d=>d.returning || d.kicks && !d.flying && d.ringsHit,'第一脚',11000);
  check(first.ringsHit === 1 && first.score >= 140, '实测穿环加分');
  for(let i=1;i<3;i++) {
    const d = await until(debug,x => !x.flying && !x.returning && x.ring && x.kicks === i, '回位', 12000);
    check(d.ring.points === 100 + i * 50, '第 ' + (i+1) + ' 脚新目标');
    await click(d);
    await until(debug,x=>x.flying,'踢飞');
  }
  await button('again').waitFor({timeout:14000});
  const end = await debug();
  check(end.won && end.kicks === 3 && end.best === end.score, '三脚落地只结算一次');
  await shot('kick-result');
  await button('again').click();
  await select('boss');
  await button('feast-help').click();
  const pause = (await debug()).feast;
  await sleep(300);
  check(pause.helpOpen && pause.phaseT === (await debug()).feast.phaseT, '金锅玩法说明暂停计时');
  await button('feast-help-close').click();
  await button('feast-pure').click();
  check(!(await debug()).feast && (await debug()).ringsHit === 0, '金锅能直接返回穿环模式');
  await select('boss');
  const phase = async () => (await debug()).feast;
  const waitPhase = n=>until(phase,f=>f.phase === n && !f.busy,'金锅第'+n+'段',4500);
  const deadline = Date.now()+55000;
  let held = false, paused = false;
  while(Date.now()<deadline) {
    const d = await debug(), f = d.feast;
    if (f.resultOpen) break;
    if (f.over && f.failReason) throw Error(f.failReason);
    if (f.busy) { await sleep(55); continue; }
    if (f.phase === 1) {
      const items = f.cut.itemPos;
      const good = items.find(i => i.kind === 'good' && i.y < 730 &&
        !items.some(b=>b.kind==='bad' && Math.hypot(i.x-b.x,i.y-b.y)<110));
      if (good) {
        await page.mouse.move(good.x-26,good.y);
        await page.mouse.down();
        await page.mouse.move(good.x+26,good.y);
        await page.mouse.up();
      }
    } else if(f.phase === 2 && f.stomp.active) {
      if(!paused) {
        await button('feast-help').click();
        await sleep(1550);
        await button('feast-help-close').click();
        const resumed = await waitPhase(2);
        check(resumed.stomp.active?.index === f.stomp.active.index && !resumed.stomp.miss, '打料暂停期间不漏料');
        paused = true;
      }
      await page.mouse.move(640,450);
      await page.mouse.down();
      await sleep(f.stomp.active.hard ? 485 : 25);
      await page.mouse.up();
    } else if(f.phase === 3) {
      const hold = f.fire.marker < f.fire.zone;
      if(hold !== held) { if(hold) await page.mouse.down(); else await page.mouse.up(); held = hold; }
    } else if(f.phase === 4) {
      if(held) { await page.mouse.up(); held = false; }
      const s = f.serve;
      if(s.state === 'aim' && Math.abs(s.angle-s.targetAngle)<.075 && Math.abs(s.power-s.targetPower)<.045) await click(d);
    }
    await sleep(28);
  }
  const done = await until(phase,f=>f.resultOpen && f.reward?.state==='done','金锅结算');
  check(Object.values(done.done).every(Boolean) && done.total > 0 && done.total <= 400,'切配、打料、掌火、上菜全部过关');
  check(calls.filter(x=>x==='/feast/reward').length===1,'只请求一次食堂奖励');
  await shot('feast-result');
  await at('[data-feast-result] [data-fg-act=feast-exit]').click();
  await at('[data-spg-fight-layer]').waitFor({state:'detached'});
  check(await pet.isVisible(), '退出战斗恢复宠物');
}
