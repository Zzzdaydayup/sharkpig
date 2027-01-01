import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {createRequire} from 'node:module';

const center = r => ({x:r.x+r.width/2, y:r.y+r.height/2});
const hit = (p,{x,y}) => p.evaluate(([x,y])=>window.__spgDesktopHitAt(x,y),[x,y]);

async function drag(page,from,to) {
  const m=page.mouse;
  await m.move(from.x,from.y);
  await m.down();
  await m.move(to.x,to.y,{steps:12});
  await sleep(165);
  await m.up();
}

export async function desktop({page,home,pet,menu,state,runtime,api,at,check,until,chromium,origin,out,errors}) {
  assert.equal(process.env.SPG_DESKTOP_E2E,'1');
  const trace=join(home,'desktop.log');
  const file=join(home,'dsh-pet','sharkpig-games.json');
  const root=at('[data-spg-runtime-root]').first();
  const hidden=()=>root.evaluate(el=>el.hidden && getComputedStyle(el).display==='none');
  const ready=()=>until(runtime,r=>r.desktop?.active,'Electron 首帧',16000);
  const visiblePet=()=>until(()=>pet.evaluate(canvas=>{
    if (!canvas.getBoundingClientRect().width) return false;
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let n=0;
    for (let i=3;i<pixels.length;i+=20) if (pixels[i]>80 && ++n>100) return true;
    return false;
  }),Boolean,'网页角色可见像素');
  const restored=async reason=>{
    await until(runtime,r=>!r.desktop?.active && !r.desktop?.enabled,'宿主注销');
    await until(hidden,h=>!h,'网页交接',3500);
    check(!(await state()).settings.desktop,reason+'后宿主设置和网页都已退出桌面模式');
  };
  async function trip(away) {
    const saved=JSON.parse(readFileSync(file,'utf8'));
    const sl=saved.secondLife;
    const startedAt=Date.now()-1000;
    sl.status=away?'away':'home';
    sl.rhythmVersion=3;
    sl.awaySince=away?startedAt:0;
    sl.trip=away?{cityId:'kyoto',startedAt,dueAt:Date.now()+3600000,stage:1,seed:'desk',takenFood:[],takenKeepsake:null,pack:sl.pack}:null;
    writeFileSync(file,JSON.stringify(saved));
    await api('reload',{});
    await until(()=>api('travel/tick'),s=>(s.trip.status==='away')===away,'旅行状态');
  }
  async function connect() {
    const info=readFileSync(join(home,'desktop-profile','DevToolsActivePort'),'utf8').split(/\r?\n/);
    assert.match(info[0],/^\d+$/);
    assert.match(info[1],/^\/devtools\/browser\/[a-f0-9-]+$/i);
    const electron=await chromium.connectOverCDP('ws://127.0.0.1:'+info[0]+info[1],{timeout:5000});
    const desk=electron.contexts()[0].pages().find(p=>p.url()===origin+'/sharkpig-games/desktop');
    assert.ok(desk);
    desk.on('pageerror',e=>errors.push(e.message));
    desk.setDefaultTimeout(6500);
    return desk;
  }

  try {
    await (await menu('设置')).click();
    const toggle=page.getByRole('switch',{name:'桌面模式'});
    await toggle.click();
    await ready();
    await until(hidden,Boolean,'网页隐藏');
    check((await state()).settings.desktop,'网页设置启动真实 Electron 并在首帧后让位');
    const desk=await connect();
    const [a,b]=await Promise.all([api('desktop/launch',{}),api('desktop/launch',{})]);
    check(a.reused && b.reused && a.pid===b.pid,'重复启动复用同一桌面进程');
    const sign=desk.locator('#spg-desk-sign');
    await trip(true);
    await sign.waitFor();
    const first=center(await sign.boundingBox());
    check(await hit(desk,first) && !await hit(desk,{x:1,y:1}),'出门木牌命中，空白仍穿透');
    const to={x:first.x+160,y:first.y-120};
    await drag(desk,first,to);
    const moved=center(await sign.boundingBox());
    check(Math.hypot(moved.x-to.x,moved.y-to.y)<3 && !await hit(desk,first),'真实桌面木牌跟随拖动，旧位置穿透');
    await desk.mouse.dblclick(moved.x,moved.y);
    await sleep(150);
    const reset=center(await sign.boundingBox());
    check(Math.hypot(reset.x-first.x,reset.y-first.y)<3,'双击木牌归位');
    await drag(desk,reset,to);
    await desk.mouse.click(to.x,to.y);
    const close=desk.getByRole('button',{name:'关闭桌面'});
    await close.waitFor();
    check(await hit(desk,center(await close.boundingBox())),'点击木牌打开可操作菜单');
    await desk.screenshot({path:join(out,'sign.png'),clip:{x:to.x-130,y:to.y-120,width:420,height:240},omitBackground:true});
    await close.click().catch(e=>{if (!desk.isClosed()) throw e;});
    await restored('木牌菜单关闭');
    await until(()=>at('[data-spg-runtime-root] [data-spg-sign]').first().isVisible(),Boolean,'网页恢复木牌',8500);
    await trip(false);
    await pet.waitFor({timeout:9000});
    check(await visiblePet(),'回家重新画出网页桌宠');
    await until(()=>toggle.getAttribute('aria-checked'),v=>v==='false','设置同步关');
    await toggle.click();
    await ready();
    await until(()=>toggle.getAttribute('aria-checked'),v=>v==='true','设置同步开');
    await toggle.click();
    await restored('网页开关关闭');
    check(await visiblePet(),'网页设置关闭后恢复可见画面');
    await api('desktop/launch',{});
    await ready();
    await page.reload();
    await until(hidden,Boolean,'网页刷新后复用桌面');
    const native=await connect();
    await native.close();
    await restored('系统关窗');
    check(await visiblePet(),'系统直接关闭窗口后网页画出角色');
    const nativeSession=await api('desktop/launch',{});
    await until(hidden,Boolean,'进程异常测试前已让位');
    // 只结束本次沙箱拉起的进程，并从已连接的浏览器核对其 PID。
    const sandboxWindow=await connect();
    const debug=await sandboxWindow.context().browser().newBrowserCDPSession();
    const {processInfo}=await debug.send('SystemInfo.getProcessInfo');
    assert.ok(processInfo.some(p=>p.type==='browser'&&p.id===nativeSession.pid));
    process.kill(nativeSession.pid);
    await restored('进程异常退出');
    await sleep(2000);
    check(await visiblePet() && !(await runtime()).desktop.active,'原生进程异常退出后恢复且未拉起僵尸窗口');
    // 模拟未安装 Electron，仍实际启动浏览器备用窗口并验证首帧交接和关闭。
    const route='**/sharkpig-games/desktop/launch';
    await page.route(route, r=>r.fulfill({json:{ok:false,reason:'no-electron'}}));
    await page.evaluate(()=>Object.defineProperty(window,'documentPictureInPicture',{value:undefined,configurable:true}));
    const [popup,opened]=await Promise.all([page.waitForEvent('popup'),page.evaluate(()=>window.__spgOpenDesktop())]);
    check(opened && await hidden() && (await runtime()).desktop.popup,'没有 Electron 时备用窗口首帧接管');
    await popup.close();
    await restored('备用窗口关闭');
    check(await visiblePet(),'备用窗口关闭后网页画出角色');
    await page.unroute(route);
    await multiScreen({page,home,origin,check,trip,until,out,api,errors});
  } catch (err) {
    if(existsSync(trace)) console.error(readFileSync(trace,'utf8').slice(-1600));
    throw err;
  } finally {
    await api('desktop/close',{}).catch(()=>{});
    await sleep(320);
  }
}

async function multiScreen({page,home,origin,check,trip,until,out,api,errors}) {
  const {_electron}=createRequire(import.meta.url)('playwright-core');
  const cookie=(await page.context().cookies(origin)).map(c=>c.name+'='+c.value).join('; ');
  const app=await _electron.launch({
    executablePath:process.env.SPG_ELECTRON_PATH,
    args:[join(import.meta.dirname,'desktop-displays.cjs'),'--url='+origin+'/sharkpig-games/desktop',
      '--user-data-dir='+join(home,'mock-displays'),'--spg-sandbox'],
    env:{...process.env,SPG_DESKTOP_COOKIE:cookie},timeout:12000,
  });
  const setLayout=value=>app.evaluate((_,v)=>globalThis.fixture.layout(v),value);
  const ignore=()=>app.evaluate(()=>globalThis.fixture.ignoring);
  const moveCursor=async p=>app.evaluate(({BrowserWindow},pt)=>{
    const b=BrowserWindow.getAllWindows()[0].getContentBounds();
    globalThis.fixture.cursor={x:b.x+pt.x,y:b.y+pt.y};
  },p);
  try {
    const desk=await app.firstWindow({timeout:6000});
    desk.on('pageerror',e=>errors.push(e.message));
    desk.setDefaultTimeout(7000);
    await desk.waitForFunction(()=>window.__spgDesktopReady);
    await desk.evaluate(()=>{
      window.clickSounds=0;
      HTMLMediaElement.prototype.play=async function(){window.clickSounds++;};
    });
    const layout=()=>desk.evaluate(()=>window.spgDesktop.info());
    // 刚出现的透明窗口会被系统短暂阻止接收按键，先等窗口稳定。
    await sleep(800);
    const input=await desk.context().newCDPSession(desk);
    async function pointer(type,pt,buttons=0) {
      await input.send('Input.dispatchMouseEvent',{type,...pt,buttons,button:'left',clickCount:1});
    }
    const evidence=[];
    const canvas=desk.locator('#stage canvas');
    const sign=desk.locator('#spg-desk-sign');
    const point=async node=>center(await node.boundingBox());
    const petPoint=async()=> {
      const r=await canvas.boundingBox();
      return desk.evaluate(rect=>{
        for(let i=0;i<10;i++) for(const dir of [1,-1]) {
          const p={x:rect.x+rect.width/2,y:rect.y+rect.height*(.5+dir*i/20)};
          if(window.__spgDesktopHitAt(p.x,p.y)) return p;
        }
        throw Error('不能命中角色 '+JSON.stringify(rect));
      },r);
    };
    async function cross(to,areaId,title,node=canvas,fast=false) {
      const p=node===canvas?await petPoint():await point(node);
      const before=await point(node);
      await moveCursor(p);
      await until(ignore,v=>!v,'鼠标可交互',2200,24);
      await pointer('mouseMoved',p);
      await sleep(100);
      await pointer('mousePressed',p,1);
      for (let i=1;i<=12;i++) {
        await pointer('mouseMoved',{x:p.x+(to.x-p.x)*i/12,y:p.y+(to.y-p.y)*i/12},1);
      }
      if (!fast) await sleep(165);
      await pointer('mouseReleased',to);
      await moveCursor({x:5,y:5});
      await until(ignore,Boolean,'松手恢复穿透',2000,24);
      const q=await point(node);
      const a=(await layout()).displays.find(d=>d.id===areaId);
      // 这些落点都在工作区内部。以抓取点为准，不能只凭角色进入目标屏幕判断成功。
      const drift=Math.hypot(q.x-before.x-(to.x-p.x),q.y-before.y-(to.y-p.y));
      evidence.push({title,from:p,to,actual:q,drift,workArea:a,bounds:(await layout()).bounds});
      writeFileSync(join(out,'displays.json'),JSON.stringify(evidence,null,2));
      check(q.x>=a.x && q.x<a.x+a.width && q.y>=a.y && q.y<a.y+a.height && drift<3,title);
    }
    for (const clickSound of [false,true]) {
      await api('settings',{physics:false,clickSound});
      await sleep(300);
      const p=await petPoint();
      await moveCursor(p);
      await until(ignore,v=>!v,'点击音效验证前命中');
      await desk.mouse.click(p.x,p.y);
      check(await desk.evaluate(()=>window.clickSounds)===Number(clickSound),'桌面点击音效跟随开关 '+(clickSound?'开':'关'));
    }
    await cross({x:420,y:370},2,'桌宠拖至负坐标、向上错位的左屏');
    await sleep(1500);
    check((await point(canvas)).x<920,'宿主同步后桌宠仍在左屏');
    await cross({x:1450,y:490},1,'左屏拖回主屏');
    await cross({x:390,y:390},2,'第二次往返仍能命中');
    await setLayout('primary');
    await sleep(350);
    check((await point(canvas)).x<1120 && await hit(desk,await petPoint()),'拔除左屏后宠物回主屏');
    await api('settings',{physics:true});
    await setLayout('right');
    await sleep(450);
    await cross({x:1530,y:970},4,'开启物理效果，快速拖至右侧竖屏',canvas,true);
    await cross({x:420,y:350},1,'竖屏快速拖回主屏',canvas,true);
    await sleep(420);
    check(Math.abs((await point(canvas)).x-420)<10,'快速跨屏松手没有意外弹飞');
    await setLayout('top');
    await sleep(350);
    await cross({x:460,y:335},3,'桌宠移到上方副屏');
    await cross({x:520,y:1130},1,'从上方副屏拖回主屏');
    const homePoint=await petPoint();
    await moveCursor(homePoint);
    await until(ignore,v=>!v,'桌宠右键命中');
    await desk.mouse.click(homePoint.x,homePoint.y,{button:'right'});
    await desk.getByRole('button',{name:'敲键盘模式'}).click();
    await desk.locator('[data-spg-bongo-canvas]').waitFor();
    await until(()=>canvas.count(),v=>v===1,'键盘画布唯一');
    await cross({x:540,y:310},3,'敲键盘模式拖到副屏');
    await cross({x:520,y:1140},1,'敲键盘模式拖回主屏');
    await trip(true);
    await sign.waitFor();
    check(!await desk.locator('[data-spg-bongo-canvas]').count(),'出门时结束敲键盘模式');
    const initial=await point(sign);
    await moveCursor(initial);
    await until(ignore,v=>!v,'木牌原生命中');
    await pointer('mouseMoved',initial);
    await pointer('mousePressed',initial,1);
    await pointer('mouseMoved',{x:initial.x+35,y:initial.y},1);
    await moveCursor({x:5,y:5});
    await sleep(120);
    check(!await ignore(),'拖动经过透明区域仍保留输入');
    await desk.evaluate(()=>window.dispatchEvent(new Event('blur')));
    await until(ignore,Boolean,'失焦后恢复穿透',2000,24);
    await pointer('mouseReleased',{x:5,y:5});
    check(!await desk.locator('#spg-desktop-menu').count(),'失焦中断木牌拖动后恢复穿透且不误开菜单');
    await cross({x:380,y:370},3,'木牌移至上屏',sign);
    await moveCursor(await point(sign));
    await until(ignore,v=>!v,'屏幕切换后重新命中木牌');
    await desk.mouse.click(380,370,{button:'right'});
    await desk.locator('#spg-desktop-menu').waitFor();
    await moveCursor({x:5,y:5});
    await until(ignore,Boolean,'菜单打开期间空白穿透',2000,24);
    await desk.locator('#spg-desktop-menu').waitFor({state:'detached',timeout:4000});
    check(await ignore(),'右键菜单打开后空白穿透，移开指针自动收起');
    await cross({x:740,y:1000},1,'木牌回主屏',sign);
    await cross({x:380,y:370},3,'木牌再到上屏',sign);
    await desk.reload();
    await sign.waitFor();
    check((await point(sign)).y<680,'重载桌面保留木牌所在屏幕和位置');
    await setLayout('primary');
    await sleep(350);
    check((await point(sign)).y<780 && await hit(desk,await point(sign)),'拔除副屏后木牌仍能命中');
    const from=await point(sign);
    await moveCursor(from);
    await until(ignore,v=>!v,'拔屏后木牌接收鼠标');
    await drag(desk,from,{x:1118,y:770});
    const edge=await sign.boundingBox();
    await moveCursor(center(edge));
    await until(ignore,v=>!v,'屏幕边缘木牌接收鼠标');
    await desk.mouse.click(center(edge).x,center(edge).y);
    const menu=await desk.locator('#spg-desktop-menu').boundingBox();
    check(edge.x+edge.width<=1120 && edge.y+edge.height<=780 && menu.x+menu.width<=edge.x &&
      menu.y+menu.height<=780,'右下角木牌和菜单均在工作区内，菜单不遮住木牌');
    await trip(false);
    await canvas.waitFor();
    check(await hit(desk,await petPoint()),'归来后桌宠可交互');
  } finally { await app.close(); }
}
