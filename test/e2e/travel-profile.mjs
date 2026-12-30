// Independent Chrome measurements. Only aggregate trace counters leave the process.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync, readFileSync, realpathSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';

const {chromium} = createRequire(import.meta.url)('playwright-core');
const origin = process.argv[2];
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const port = new URL(origin).port;
const home = realpathSync.native(process.env.DSH_HOME);
assert.equal(dirname(home), realpathSync.native(tmpdir()));
assert.match(basename(home), /^spg-accept-[a-f0-9]+$/);
assert.ok(port && port!=='3080' && existsSync(join(home,'.spg-sandbox')) && existsSync(join(home,'web-'+port+'.pid')));
const token = existsSync(join(home,'token.txt')) ? readFileSync(join(home,'token.txt'),'utf8').trim() : '';
const build = JSON.parse(readFileSync(new URL('../../lib/client-build.json',import.meta.url))).id;
const out = join(import.meta.dirname,'../out/travel-'+Date.now());
mkdirSync(out,{recursive:true});
console.log('Evidence '+out);
const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const results = {build,chrome:browser.version(),runs:[]};
const persist=()=>writeFileSync(join(out,'metrics.json'),JSON.stringify(results,null,2));
const round=n=>Math.round(n*100)/100;

// Use a time zone with the desired light, without replacing Date, timers or frame scheduling.
function timezone(hour) {
  const offset=(hour-new Date().getUTCHours()+36)%24-12;
  return offset===0 ? 'UTC' : 'Etc/GMT'+(offset>0?'-':'+')+Math.abs(offset);
}
async function run({label,dpr,rate,zone}) {
  const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:dpr,timezoneId:zone});
  page.setDefaultTimeout(7500);
  const $=s=>page.locator(s);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const perf=async()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
  const record={label,dpr,rate,zone,scenes:{},errors:[]};
  results.runs.push(record);
  const shot=async(name,el=$('.spg-travelpanel'))=>el.screenshot({path:join(out,label+'-'+name+'.png'),scale:'css'});
  page.on('pageerror',e=>record.errors.push(e.message));
  page.on('response',r=>{
    const path=new URL(r.url()).pathname;
    if(path.startsWith('/sharkpig-games/') && r.status()>=400) record.errors.push(path+' '+r.status());
  });
  await page.addInitScript(()=>{
    const prototype=CanvasRenderingContext2D.prototype;
    const draw=prototype.drawImage;
    window.travelStats={pig:0,main:0,first:0};
    prototype.drawImage=function(...args) {
      const c=this.canvas;
      if(c.classList.contains('v5w-pig-canvas')){
        window.travelStats.pig++;
        if(window.pigTimes) window.pigTimes.push(performance.now());
        if(!window.travelStats.first) window.travelStats.first=performance.now();
      } else if(c.getRootNode()?.host?.matches?.('[data-spg-runtime-root]')) window.travelStats.main++;
      return draw.apply(this,args);
    };
  });
  if(token) assert.ok((await page.request.get(origin+'/?token='+encodeURIComponent(token))).ok());
  const rt=await (await page.request.get(origin+'/sharkpig-games/runtime')).json();
  assert.ok(rt.enabled && rt.build.ok && rt.build.id===build);
  const trace={};
  cdp.on('Tracing.dataCollected',({value})=>{
    for(const {name,dur} of value) {
      if(!['DrawFrame','Paint','RasterTask','FireAnimationFrame','PrePaint','CompositeLayers','Layout','UpdateLayoutTree'].includes(name)) continue;
      const item=trace[name]??={count:0,us:0}; item.count++; item.us+=dur||0;
    }
  });
  // The frame probe itself wakes the main thread. Also sample without tracing or a
  // requestAnimationFrame probe. Record the actor's own draws, including held poses.
  async function passive(name,style='') {
    const css=style?await page.addStyleTag({content:style}):null;
    try {
      await sleep(650);
      await page.evaluate(()=>{window.pigTimes=[];});
      const a=await perf();
      await sleep(3200);
      const b=await perf();
      const times=await page.evaluate(()=>{const t=window.pigTimes;window.pigTimes=null;return t;});
      const gaps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b);
      const pig=times.length,pigP95=gaps.length?round(gaps[Math.floor(gaps.length*.95)]):null;
      const ms=k=>round((b[k]-a[k])*1000/(b.Timestamp-a.Timestamp));
      const data={seconds:round(b.Timestamp-a.Timestamp),taskMs:ms('TaskDuration'),styleMs:ms('RecalcStyleDuration'),
        scriptMs:ms('ScriptDuration'),layouts:b.LayoutCount-a.LayoutCount,styles:b.RecalcStyleCount-a.RecalcStyleCount,pig,pigP95};
      (record.passive??={})[name]=data;
      console.log('passive',name,JSON.stringify(data));
      persist();
    } finally {
      if(css) await css.evaluate(el=>el.remove());
    }
  }
  async function measure(scene) {
    await sleep(520);
    for (const key of Object.keys(trace)) delete trace[key];
    await cdp.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline.frame,disabled-by-default-devtools.timeline',transferMode:'ReportEvents'});
    const a=await perf();
    const sample=await page.evaluate(async()=>{
      const log=[],start=performance.now(),before={...window.travelStats};
      const canvas=document.querySelector('.v5w-pig-canvas');
      const box=canvas?.getBoundingClientRect();
      await new Promise(resolve=>{
        const step=t=>{log.push(t); if(t-start<3200) requestAnimationFrame(step); else resolve();};
        requestAnimationFrame(step);
      });
      const dt=log.slice(1).map((t,i)=>t-log[i]).sort((a,b)=>a-b);
      const elapsed=(log.at(-1)-log[0])/1000;
      return {seconds:elapsed,rafHz:dt.length/elapsed,p95:dt[Math.floor(dt.length*.95)],worst:dt.at(-1),
        over25:dt.filter(v=>v>25).length,frames:dt.length,canvas:box?[canvas.width,canvas.height,Math.round(box.width),Math.round(box.height)]:null,
        pig:window.travelStats.pig-before.pig,main:window.travelStats.main-before.main,
        animations:document.querySelector('.v5w')?.getAnimations({subtree:true}).filter(a=>a.playState==='running').length||0};
    });
    const b=await perf();
    const done=once(cdp,'Tracing.tracingComplete');
    await cdp.send('Tracing.end'); await done;
    const dt=b.Timestamp-a.Timestamp;
    const delta=name=>round((b[name]-a[name])*1000/dt);
    const r={...sample,seconds:round(sample.seconds),rafHz:round(sample.rafHz),p95:round(sample.p95),worst:round(sample.worst),
      taskMs:delta('TaskDuration'),scriptMs:delta('ScriptDuration'),layoutMs:delta('LayoutDuration'),styleMs:delta('RecalcStyleDuration'),
      layouts:b.LayoutCount-a.LayoutCount,styles:b.RecalcStyleCount-a.RecalcStyleCount,
      trace: Object.fromEntries(Object.entries(trace).map(([k,m])=>[k,{hz:round(m.count/dt),msPerSecond:round(m.us/1000/dt)}]))};
    record.scenes[scene]=r;
    console.log(label,scene,'rAF',r.rafHz,'p95',r.p95,'task ms/s',r.taskMs,'layout',r.layouts,'draw pig/main',r.pig,r.main,'paint ms/s',r.trace.Paint?.msPerSecond||0);
    persist();
  }
  try{
    await page.goto(origin);
    const main=$('[data-spg-runtime-root] canvas').first();
    await main.waitFor();
    const next=page.getByText('继续',{exact:true});
    if(await next.isVisible()) await next.click();
    const start=page.getByText('开始使用',{exact:true});
    if(await start.waitFor({timeout:1700}).then(()=>true,()=>false)) {await page.keyboard.press('Escape');await start.waitFor({state:'hidden'});}
    await cdp.send('Emulation.setCPUThrottlingRate',{rate});
    await measure('desktop');
    await main.click({button:'right'});
    const travel=$('[data-spg-menu-item]').filter({hasText:'旅行'});
    await travel.waitFor();
    const t=await page.evaluate(()=>performance.now());
    await travel.click();
    await page.mouse.move(20,640);
    await $('.v5w').waitFor();
    await page.waitForFunction(()=>window.travelStats.first>0);
    record.firstPigMs=round(await page.evaluate(()=>window.travelStats.first)-t);
    record.daypart=await $('.v5w').getAttribute('data-v5-daypart');
    await measure('room');
    record.atlas=await page.evaluate(start=>{
      const pages=performance.getEntriesByType('resource').filter(e=>e.startTime>=start && e.name.includes('/atlas/'));
      return {requests:pages.length,bodyBytes:pages.reduce((s,v)=>s+v.encodedBodySize,0),
        paths:pages.map(e=>new URL(e.name).pathname)};
    },t);
    await shot('room');
    const hot=name=>$('[data-v5-hot="'+name+'"]').first().click();
    await hot('door'); await $('[data-v5-scene=garden]').waitFor();
    await page.mouse.move(25,650);
    await measure('garden');
    await shot('garden');
    if(label==='stress') {
      for (const slowdown of [1,2,6,8,12]) {
        await cdp.send('Emulation.setCPUThrottlingRate',{rate:slowdown});
        await measure('garden'+slowdown);
      }
      await cdp.send('Emulation.setCPUThrottlingRate',{rate});
    }
    if(label==='night'){
      const style=await page.addStyleTag({content:'.v5w-particles{display:none!important}'});
      await measure('noParticles');
      await style.evaluate(el=>el.remove());
      const hidden=await page.addStyleTag({content:'.v5w-inner{display:none!important}'});
      await measure('noScene');
      await hidden.evaluate(el=>el.remove());
    }
    await hot('postbox'); await $('[data-v7-mailbox]').waitFor();
    await measure('mail');
    await shot('mail',$('[data-v7-mailbox]'));
    await $('[data-v7-mail-close]').click();
    await hot('gate'); await $('[data-v5-scene=post]').waitFor();
    await page.mouse.move(25,650);
    await measure('post'); await shot('post');
    await page.emulateMedia({reducedMotion:'reduce'});
    await $('[data-v5-reduced="1"]').waitFor();
    await measure('reduced');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await $('[data-v5-reduced="0"]').waitFor();
    await hot('door'); await $('[data-v5-scene=garden]').waitFor();
    await page.setViewportSize({width:856,height:495});
    await page.mouse.move(10,450);
    await sleep(650); await shot('compact');
    if(label==='stress'){
      await page.setViewportSize({width:1280,height:800});
      record.passiveRate=6;
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:record.passiveRate});
      await passive('garden');
      await passive('noParticles','.v5w-particles{display:none!important}');
      await passive('noSky','.v5w-sky{display:none!important}');
      await passive('noContinuousCSS','.v5w *,.v5w *::after,.v5w *::before{animation:none!important}');
      await passive('gardenRepeat');
      await hot('postbox'); await $('[data-v7-mailbox]').waitFor();
      await passive('paused');
      await page.emulateMedia({reducedMotion:'reduce'});
      await $('[data-v7-mail-close]').click();
      await $('[data-v5-reduced="1"][data-v5-paused="0"]').waitFor();
      await passive('reduced');
      await cdp.send('Emulation.setCPUThrottlingRate',{rate});
    }
    await $('.spg-close').click(); await main.waitFor();
    const count=await page.evaluate(()=>window.travelStats.main);
    await page.waitForFunction(n=>window.travelStats.main>n,count);
    assert.deepEqual(record.errors,[]);
    for(const [name,s] of Object.entries(record.scenes)) {
      if(name!=='desktop') assert.equal(s.main,0,label+' '+name+' hidden desktop still drawing');
      if(name==='mail'||name==='reduced') {
        assert.equal(s.pig,0,label+' '+name+' actor still drawing');
        assert.equal(s.animations,0,label+' '+name+' active stage animations');
      }
    }
  }catch(e){
    await page.screenshot({path:join(out,'failed.png')}).catch(()=>{});
    throw e;
  }finally{persist(); await page.close();}
}
try {
  const session=await browser.newBrowserCDPSession();
  const info=await session.send('SystemInfo.getInfo');
  results.renderer=info.gpu.auxAttributes.glRenderer;
  results.compositing=info.gpu.featureStatus.gpu_compositing;
  console.log(build,results.chrome,results.renderer,results.compositing);
  await run({label:'night',dpr:1,rate:1,zone:timezone(22)});
  await run({label:'day',dpr:1,rate:1,zone:timezone(12)});
  await run({label:'stress',dpr:2,rate:4,zone:timezone(22)});
}finally{await browser.close();}
