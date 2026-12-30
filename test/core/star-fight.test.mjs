import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starPunch, kickRing, crossesRing, initialFightState, resetFightState} from '../../core/fight.js';

test('三星只在满格且重拳进入金区时激活，重开清除', () => {
  for (const time of [.6,.7,.9]) assert.equal(starPunch(3,time),160);
  for (const time of [0,.59,.91,Infinity,NaN]) assert.equal(starPunch(3,time),0);
  assert.equal(starPunch(2,.7),0);
  const s=initialFightState({mode:'kick',variant:'pure'});
  Object.assign(s,{ring:{x:11},stars:3,ringsHit:2,starHits:1});
  resetFightState(s);
  assert.deepEqual(s,initialFightState({mode:'kick',variant:'pure'}));
});

test('三个星环始终在可达区，向空侧布置，窄窗不能直接得分', () => {
  const geometry={W:420,H:236};
  for (const w of [600,856,1280,1920,3840]) {
    for (const x of [0,(w-420)/2,w-420]) {
      const home={x,y:100};
      for(let i=0;i<3;i++) {
        const ring=kickRing(home,geometry,{w,h:495},20,i);
        assert.ok(ring.x>=210 && ring.x<=w-210 && ring.y>=118 && ring.y<=357);
        assert.ok(Math.abs(ring.x-x-210)>ring.r);
        assert.equal(ring.points,100+i*50);
      }
    }
  }
  assert.equal(kickRing({x:0,y:0},geometry,{w:450,h:300},20,0),null);
});

test('星环高速穿越、擦边、静止、逆向与离开判断',()=>{
  const ring={x:100,y:100,r:20};
  for(const y of [80,100,120,121]) {
    assert.equal(crossesRing(ring,{x:500,y},{x:0,y}),y<=120);
  }
  assert.equal(crossesRing(ring,{x:10,y:100},{x:70,y:100}),false);
  assert.equal(crossesRing(ring,ring,ring),true);
  assert.equal(crossesRing(null,ring,ring),false);
});
