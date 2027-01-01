// Only the screen inventory and OS cursor are simulated. Electron, preload, native
// pass-through, DSH, and renderer input are the same as in the installed plugin.
const {app,screen} = require('electron');
const {join}=require('node:path');
const {existsSync}=require('node:fs');
const home=process.env.DSH_HOME;
if (!existsSync(join(home,'.spg-sandbox')) || !process.argv.includes('--spg-sandbox')) throw Error('sandbox required');
const primary={id:1,bounds:{x:0,y:0,width:1120,height:820},workArea:{x:0,y:0,width:1120,height:780}};
const left={id:2,bounds:{x:-920,y:-150,width:920,height:750},workArea:{x:-920,y:-120,width:920,height:720}};
const top={id:3,bounds:{x:90,y:-720,width:930,height:720},workArea:{x:90,y:-720,width:930,height:680}};
const right={id:4,bounds:{x:1120,y:80,width:720,height:1150},workArea:{x:1120,y:80,width:720,height:1110}};
let displays=[primary,left];
globalThis.fixture={
  cursor:{x:0,y:0}, ignoring:true,
  layout(which) {
    displays=[primary, {left,top,right}[which]].filter(Boolean);
    screen.emit('display-metrics-changed',{},primary,['bounds','workArea']);
  }
};
app.once('ready',()=>{
  screen.getAllDisplays=()=>displays;
  screen.getPrimaryDisplay=()=>primary;
  screen.getCursorScreenPoint=()=>globalThis.fixture.cursor;
});
app.on('browser-window-created',(_e,win)=>{
  const original=win.setIgnoreMouseEvents.bind(win);
  win.setIgnoreMouseEvents=(ignore,opts)=>{
    original(ignore,opts);
    globalThis.fixture.ignoring=ignore;
  };
  // The test cursor is virtual. Keep the window below the operator's programs.
  win.setAlwaysOnTop=()=>{};
});
require(join(home,'profiles/web/node_modules/dsh-pet-games/assets/desktop-shell/main.cjs'));
