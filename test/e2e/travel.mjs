import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

// Advance only the isolated clock fixture. DSH's scheduler must produce the actual return and journal.
export async function travel({page, home, api, state, menu, at, shot, check, until, calls}) {
  const file = join(home,'dsh-pet','sharkpig-games.json');
  const settle = selector => at(selector).evaluate(el => Promise.all(
    el.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished.catch(()=>{}))
  ));
  async function arrive(cityId) {
    const saved = JSON.parse(readFileSync(file,'utf8'));
    const sl = saved.secondLife;
    const startedAt = Date.now() - 25 * 3600000;
    const count = sl.returns.length;
    sl.stats.trips++;
    sl.status='away';
    sl.rhythmVersion=3;
    sl.awaySince=startedAt;
    sl.trip={cityId,startedAt,dueAt:Date.now()-1000,stage:1,seed:'e2e-'+cityId,takenFood:[],takenKeepsake:null,pack:sl.pack};
    writeFileSync(file,JSON.stringify(saved));
    await api('reload',{});
    const back = await until(state,s=>s.secondLife.status==='home' && s.secondLife.returns.length===count+1,'归来');
    check(back.secondLife.journal.entries[0].cityId===cityId,'归来生成手账 '+cityId);
    await page.reload();
    const start = page.getByText('开始使用',{exact:true});
    if (await start.waitFor({timeout:1500}).then(()=>true,()=>false)) {
      await page.keyboard.press('Escape');
      await start.waitFor({state:'hidden'});
    }
    await (await menu('旅行')).click();
    await at('[data-v5-hot=parcel]').click();
    await at('[data-v5-action=postcard-flip]').click();
    await until(state,s=>!s.secondLife.latestReturn.voicePending,'便条');
    await settle('[data-v5-overlay=postcard]');
    await shot('postcard-'+cityId);
    if (cityId==='lisbon') {
      check((await at('[data-v7-postscript]').innerText()).includes('电车'),'回信随里斯本明信片一起拆开');
      await at('[data-v7-write-next]').click();
    } else {
      await at('[data-v5-overlay=postcard] [data-v5-action=close]').click();
      await at('[data-v5-hot=door]').click();
      await at('[data-v5-hot=postbox]').click();
    }
    await at('[data-v7-mail-input]').waitFor();
  }
  await arrive('kyoto');
  const letter='替我听听，这座城有什么声音？';
  await at('[data-v7-mail-idea="听一听"]').click();
  check(await at('[data-v7-mail-input]').inputValue()===letter,'听一听生成可编辑便签');
  await at('[data-v7-mail-send]').click();
  await at('[data-v7-mail-msg]').waitFor();
  check((await state()).secondLife.journal.entries[0].userNote===letter,'投递便签落盘');
  await page.keyboard.press('Escape');
  await at('[data-v7-mailbox]').waitFor({state:'detached'});
  check(await at('[data-v5-shell-scene=garden]').isVisible(),'Esc 只关闭信箱');
  await at('[data-v5-hot=postbox]').click();
  check(await at('[data-v7-mail-input]').inputValue()===letter,'重开邮筒仍有便签');
  await page.setViewportSize({width:856,height:495});
  await arrive('lisbon');
  const sl=(await state()).secondLife;
  check(sl.journal.entries[0].letterTheme==='sound' && sl.journal.entries[0].reply?.includes('里斯本') &&
    sl.journal.entries[1].userNote===letter, '下一趟按听觉心愿回信并保留上一页便签');
  check((await at('[data-v7-mail-reply]').innerText()).includes(sl.journal.entries[0].reply),'小窗可读回信');
  check(calls.filter(x=>x==='/life/voice').length===2,'两趟各请求一次便条');
  await settle('[data-v7-mailbox]');
  const rect=await at('[data-v7-mail-reply]').boundingBox();
  check(rect.y>=0 && rect.y+rect.height<=495 && rect.x>=0 && rect.x+rect.width<=856, '回信在小窗视区内');
  await shot('mailbox-compact');
  await at('[data-v7-mail-close]').click();
  // The visual stall and its transparent hit area share the same coordinates and handler.
  const stall=await at('[data-v5-hot=shop]').boundingBox();
  await page.mouse.click(stall.x+stall.width/2,stall.y+stall.height/2);
  await at('[data-v7-shop-pick=bento_short]').click();
  await at('[data-v7-shop-bag-btn=bento_short]').click();
  const bought=await until(state,s=>s.secondLife.shop.pack.bento==='bento_short','装入饭团');
  check(bought.secondLife.shop.wallet===sl.shop.wallet-5,'饭团入包只扣五片三叶草');
  await at('[data-v7-shop-busy="0"] [data-v7-shop-remove=bento]').click();
  const refunded=await until(state,s=>!s.secondLife.shop.pack.bento,'取下饭团');
  check(refunded.secondLife.shop.wallet===sl.shop.wallet && calls.filter(x=>x==='/life/shop').length===2,'取下饭团全额退还一次');
  await at('[data-v7-shop-close]').click();
  await at('[data-v5-world][data-v5-paused="0"]').waitFor();
  const stage=at('[data-v5-world]');
  const box=await stage.boundingBox();
  check(box.x>=0 && box.y>=0 && box.x+box.width<=856 && box.y+box.height<=495 &&
    Math.abs(box.width/box.height-1.6)<.01, '小窗舞台完整显示，保持 16∶10');
  const point=(x,y)=>page.mouse.click(box.x+box.width*x,box.y+box.height*y);
  await point(.1,.78);
  await at('.v5w-splash').waitFor({state:'attached'});
  check(await at('[data-v5-fx=ripple]').count()===3,'池塘点按溅起水花与三圈水纹');
  await point(.16,.3);
  await at('[data-v5-fx=leaves]').first().waitFor({state:'attached'});
  check(await at('[data-v5-fx=leaves]').count()===5,'点树飘下五片叶子');
  await point(.89,.86);
  await at('[data-v5-world][data-v5-pig-action="移动-小跑"]').waitFor();
  await at('[data-v5-hot=postbox]').click();
  await at('[data-v5-world].is-paused').waitFor();
  const active=()=>stage.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length);
  await until(active,n=>n===0,'暂停包括伪元素在内的场景动画');
  const actor=at('[data-v5-pig]');
  const left=async()=>(await actor.boundingBox()).x;
  const pausedX=await left();
  await page.waitForTimeout(280);
  check(await stage.getAttribute('data-v5-pig-moving')==='1' && Math.abs(await left()-pausedX)<.1,
    '途中开邮筒，角色停在原处');
  await at('[data-v7-mail-close]').click();
  await until(()=>stage.getAttribute('data-v5-pig-moving'),v=>v==='0','关邮筒继续走到终点');
  check(await left()>pausedX+1,'恢复后角色走到右侧草坪');
  await point(.42,.94);
  await at('[data-v5-hot=pigeon]').click();
  await at('[data-v5-fx=pigeon]').first().waitFor({state:'attached'});
  check(await at('[data-v5-fx=pigeon]').count()===2,'小邮局点鸽子有回应');
  await page.emulateMedia({reducedMotion:'reduce'});
  await at('[data-v5-reduced="1"]').waitFor();
  await until(active,n=>n===0,'减少动态效果时停下场景动画');
  await at('[data-v5-hot=pig]').click();
  await until(()=>stage.getAttribute('data-v5-pig-action'),v=>v!=='idle','静态模式摸猪响应');
  await until(()=>stage.getAttribute('data-v5-pig-action'),v=>v==='idle','静态模式摸猪后复位');
  check(await active()===0,'静态模式仍能摸猪，回应后回到静止状态');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await at('[data-v5-reduced="0"]').waitFor();
  await until(active,n=>n>0,'恢复系统动效');
  await page.keyboard.press('Escape');
  await at('[data-v5-shell-scene]').waitFor({state:'detached'});
}
