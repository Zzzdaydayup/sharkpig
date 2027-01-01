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
  async function star() {
    await click(); await sleep(108);
    await click(); await sleep(108);
    const {hit}=await debug();
    await page.mouse.move(hit.x,hit.y);
    await page.mouse.down();
    await until(debug,x=>x.charge>=.65 || x.ended,'完美蓄力',2500,12);
    await page.mouse.up();
  }
  await star();
  const burst=await debug();
  check(burst.starHits===1 && burst.stars===0 && burst.dmg>340,'第三拳长按命中金区，仅消耗一次三星');
  await sleep(185);
  await shot('fist');
  for(let n=0;n<22;n++) {
    const d=await debug();
    if(d.state==='stagger') break;
    await click(d); await sleep(105);
  }
  const broken=await debug();
  check(broken.state==='stagger','持续轻拳积满架势并破防');
  const air=await until(debug,d=>d.state==='launched','破防后击飞',3500,16);
  await click(air);
  const spin=await until(debug,d=>Math.abs(d.pos.rot)>80,'惯性翻滚',2100,16);
  check(spin.chaseHits===1 && spin.dmg>air.dmg,'空中追打实际造成一次伤害');
  await sleep(190);
  await shot('roll');
  const landed=await until(debug,d=>d.state==='downed' && !d.landing,'着地缓冲',8000,25);
  check(landed.pos.rot===0 && Math.abs(landed.pos.y+landed.geometry.H+16-800)<1,'落到地面后平稳回正');
  await until(debug,d=>d.immune>0,'起身保护');
  await click();
  check((await debug()).dmg===landed.dmg,'起身保护期间不受伤');
  await until(debug,d=>!d.immune,'起身结束');
  async function finishFist() {
    const deadline=Date.now()+55000;
    while(Date.now()<deadline){
      const d=await debug();
      if (d.ended) break;
      const food=d.projPos.find(p=>p.mode==='throw');
      if(food) { await page.mouse.click(food.x,food.y); await sleep(35); continue; }
      if(d.state==='mole' && d.mole) await page.mouse.click(d.mole.x,d.mole.y);
      else if(d.immune>0 || ['downed','morph','blurred','tel','attack'].includes(d.state)) {await sleep(42);continue;}
      else if(d.state==='shell' || (d.stars>=2 && d.state!=='launched')) {
        await page.mouse.move(d.hit.x,d.hit.y);
        await page.mouse.down();
        await until(debug,x=>x.ended || !x.holdCharging || x.charge>=.65,'攒劲',2100,16);
        await page.mouse.up();
      } else await click(d);
      await sleep(117);
    }
  }
  await finishFist();
  await button('again').waitFor();
  const won = await debug();
  check(won.won && won.starHits > 0 && won.best === won.score, '老七拳通关、战绩和最高分');
  await button('again').click();
  const fresh = await debug();
  check(!fresh.dmg && !fresh.starHits && !fresh.stars && fresh.best === won.score, '重开保留记录并清空蓄力');
  await select('boss');
  await finishFist();
  await button('again').waitFor();
  check((await debug()).won,'老七拳 BOSS 版从满血到胜利');
  await shot('boss-result');
  await button('again').click();
  await select('pure');
  await select('kick');
  const aim = await debug();
  check(aim.variant === 'pure' && aim.ring?.points === 100, '乐恩脚首个星环');
  await page.mouse.move(aim.hit.x, aim.hit.y);
  await page.mouse.down();
  // Slight lift offsets gravity. Only mouse events control charge and flight.
  await page.mouse.move(aim.ring.x, aim.ring.y - 58);
  await until(debug,x=>x.shotPreview?.aligned && x.aim.meter > .78,'星环瞄准',3200,10);
  await shot('kick');
  await until(debug,x=>x.shotPreview?.aligned && x.aim.meter > .8,'踢击蓄力',3200,10);
  await page.mouse.up();
  const first = await until(debug,d=>d.returning || d.kicks && !d.flying && d.ringsHit,'第一脚',11000);
  check(first.ringsHit === 1 && first.score >= 140, '实测穿环加分');
  for(let i=1;i<3;i++) {
    const d = await until(debug,x => !x.flying && !x.returning && x.ring && x.kicks === i, '回位', 12000);
    check(d.ring.points === 100 + i * 50, '第 ' + (i+1) + ' 脚新目标');
    if (i===1) {
      await page.mouse.move(d.hit.x,d.hit.y);
      await page.mouse.down();
      await page.mouse.move(d.hit.x,d.hit.y-90);
      await page.mouse.up();
    } else await click(d);
    await until(debug,x=>x.flying,'踢飞');
    if(i===1) {
      const floor=await until(debug,x=>x.returning,'垂直轻踢落地',9000);
      check(floor.bounces>0 && floor.wallHits===0 && floor.score-d.score<176,'原地弹跳不重复计撞墙分');
    }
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
  let held = false, paused = false, cutShown = false, fireShown = false;
  while(Date.now()<deadline) {
    const d = await debug(), f = d.feast;
    if (f.resultOpen) break;
    if (f.over && f.failReason) throw Error(f.failReason);
    if (f.busy) { await sleep(55); continue; }
    if (f.phase === 1) {
      const items = f.cut.itemPos;
      if(!cutShown && items.some(i=>i.y<630)){
        await shot('cut'); cutShown = true; continue;
      }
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
        await shot('stomp');
      }
      if(f.stomp.active.index<1){await sleep(50);continue;}
      await page.mouse.move(640,450);
      await page.mouse.down();
      await sleep(f.stomp.active.hard ? 485 : 25);
      await page.mouse.up();
    } else if(f.phase === 3) {
      if(!fireShown) { await shot('fire'); fireShown = true; }
      const hold = f.fire.marker < f.fire.zone;
      if(hold !== held) { if(hold) await page.mouse.down(); else await page.mouse.up(); held = hold; }
    } else if(f.phase === 4) {
      if(held) { await page.mouse.up(); held = false; }
      break;
    }
    await sleep(28);
  }
  await waitPhase(4);
  check((await phase()).stomp.miss===1 && (await phase()).stomp.hits===6,'打料漏一份后补齐六份继续过关');
  await shot('serve');
  await page.setViewportSize({width:3840,height:650});
  await sleep(180);
  const big=await debug();
  const goal=big.feast.serve;
  check(goal.potX-big.hit.x<=1880**2/2300, '超宽窗口金锅仍在最大射程内');
  const off=await until(debug,d=>{
    const s=d.feast.serve;
    return (620+1260*s.power)**2*Math.sin(2*s.angle)/2300 < s.potX-d.hit.x-160;
  },'蓄力不足',5200,12);
  await click(off);
  await until(phase,f=>f.serve.state==='miss','故意踢空');
  await page.setViewportSize({width:856,height:495});
  const retry=await until(phase,f=>f.serve.state==='aim','小窗重试');
  check(retry.serve.score===85 && retry.serve.misses===1,'踢空后缩窗保留扣分和次数');
  await shot('serve-small');
  await page.setViewportSize({width:3840,height:650});
  await sleep(180);
  const restored=await phase();
  check(restored.serve.potX===goal.potX && restored.serve.score===85,'恢复窗口后锅位与分数不重置');
  const ready=await until(debug,d=>{
    const s=d.feast.serve;
    return s.oscT%1.8>1.75;
  },'方向与力度进入命中窗口',5500,8);
  await click(ready);
  await until(phase,f=>f.serve.state==='flight','上菜飞行');
  await page.setViewportSize({width:1280,height:800});
  await until(phase,f=>f.serve.state==='hit','飞行时缩放仍命中',3000);
  check(!(await at('[data-feast-hint]').innerText()).includes('翻车'),'成功进锅无失败提示');
  await until(phase,f=>f.reward?.state==='done','入锅即结算');
  const done = await until(phase,f=>f.resultOpen && f.reward?.state==='done','金锅结算');
  check(done.score.serve===85,'上菜按一次踢空计 85 分');
  check(Object.values(done.done).every(Boolean) && done.total > 0 && done.total <= 400,'切配、打料、掌火、上菜全部过关');
  check(calls.filter(x=>x==='/feast/reward').length===1,'只请求一次食堂奖励');
  await shot('feast-result');
  await button('feast-again').click();
  const restarted=await waitPhase(1);
  check(restarted.total===0 && !restarted.reward && !restarted.serve,'再来一锅清空分数、领奖状态和上菜位置');
  const failed=await until(phase,f=>!!f.failReason,'故意漏掉三份好料',9000);
  const retryCut=await until(phase,f=>f.gen!==failed.gen && !f.busy,'切配失败自动重开',3500);
  check(retryCut.phase===1 && retryCut.total===0 && !retryCut.cut.miss &&
    calls.filter(x=>x==='/feast/reward').length===1,'失败后从切配重新开始，不发奖');
  await button('feast-exit').click();
  await at('[data-spg-fight-layer]').waitFor({state:'detached'});
  check(await pet.isVisible(), '退出战斗恢复宠物');
  await (await menu('打鲨猪')).click();
  await select('pure');
  await select('kick');
  await page.setViewportSize({width:856,height:495});
  await until(debug,d=>d.ring?.x<856 && d.hit.y<495,'小窗站位');
  await shot('kick-small');
  await click();
  await until(debug,d=>d.flying && Math.abs(d.pos.rot)>3,'飞行中退出');
  await page.keyboard.press('Escape');
  await at('[data-spg-fight-layer]').waitFor({state:'detached'});
  check(!(await pet.evaluate(el=>el.style.transform.includes('rotate('))) &&
    !(await at('.fg-arena').count()), '空中退出不残留旋转或场景');
  await page.setViewportSize({width:1280,height:800});
}
