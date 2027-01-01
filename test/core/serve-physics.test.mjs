import test from 'node:test';
import assert from 'node:assert/strict';
import {servePlan, serveShot, servePosition, serveAim, serveBand, SERVE} from '../../core/fight.js';

const geo={W:420,H:236.25};
const layouts=[];
for(const w of [320,390,540,640,856,1024,1280,1440,1920,2560,3440,3840,5120,7680]){
  for(const h of [320,495,650,800,1080,1440]){
    for(const start of [0,.5,1]) for(const pot of [0,.5,1]) for(const angle of [0,.5,1]){
      layouts.push({w,h,s:servePlan({w,h},geo,{start,pot,angle})});
    }
  }
}

test('金锅在 2268 组视口与随机布局下均可命中，方向与力度在可用区间',()=>{
  for(const {w,s} of layouts){
    const shot=serveShot(s.targetAngle,s.targetPower);
    assert.ok(s.potX<w && s.potX>0 && s.pigHome.x+geo.W/2>0);
    assert.ok(s.targetPower>=0 && s.targetPower<=1);
    assert.ok(s.angMin<s.targetAngle && s.targetAngle<s.angMax);
    assert.ok(s.powMin<s.targetPower && s.targetPower<s.powMax);
    assert.ok(Math.abs(s.pigHome.x+geo.W/2+shot.range-s.potX)<1e-6);
    const end=servePosition(s,shot,shot.duration);
    assert.equal(end.done,true);
    assert.equal(end.y,s.floor-geo.H);
  }
});

test('上菜两种摆动方向都有连续点击窗口，不依赖撞上某一个精确帧',()=>{
  for(const {s} of layouts) for(const t of [1.8,3.6]){
    for(let ms=-50;ms<=50;ms+=5){
      const {angle,power}=serveAim(s,t+ms/1000);
      const hit=serveShot(angle,power).range+s.pigHome.x+geo.W/2;
      assert.ok(Math.abs(hit-s.potX)<SERVE.radius);
    }
  }
});

test('上菜力度金区与实际落点判定一致，包含力度上下限',()=>{
  for (const {s} of layouts) {
    const dx=s.potX-s.pigHome.x-geo.W/2;
    for (let i=0;i<36;i++) {
      const {angle,power}=serveAim(s,i/10);
      const band=serveBand(angle,dx);
      for (const p of [0,power,1]) {
        const canHit=Math.abs(serveShot(angle,p).range-dx)<=SERVE.radius;
        assert.equal(Boolean(band && p>=band.min && p<=band.max),canHit);
      }
    }
  }
});

test('超宽屏、低帧率和掉帧都在真正落地时判定，不多积分一帧',()=>{
  const s=servePlan({w:3840,h:650},geo,{start:.16,pot:.66,angle:.4});
  for(const power of [0,s.targetPower,1]){
    const shot=serveShot(s.targetAngle,power);
    const exact=servePosition(s,shot,shot.duration);
    assert.equal(Math.abs(exact.x+geo.W/2-s.potX)<=96, power===s.targetPower);
    for(const fps of [15,20,30,60,90,120,144,240]){
      let tick=0, current;
      do { current=servePosition(s,shot,++tick/fps); } while(!current.done && tick<500);
      assert.deepEqual(current,exact);
    }
  }
});
