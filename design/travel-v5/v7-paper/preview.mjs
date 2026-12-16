#!/usr/bin/env node
/**
 * design/travel-v5/v7-paper/preview.mjs —— V7 纸品（手账拼贴 / 三叶草小摊 / 小邮筒）定调预览。
 *
 * 只加载 38-paper-v7 / 89e-journal-v7 / 89f-shop-v7 / 89g-mailbox-v7 与真实 v5/v3/v7 素材，
 * 用无头 Chrome 直接截图；不写存档、不依赖 build、不依赖 89 的 portal。
 *
 * 用法：node design/travel-v5/v7-paper/preview.mjs [--only=journal,shop,mailbox,all]
 * 产物：同目录 <scene>.png
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, unlinkSync, mkdtempSync, rmSync } from 'node:fs';
import { readFile as readFileAsync, stat as statAsync } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const PARTS = join(ROOT, 'lib', 'client', 'parts');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css; charset=utf-8' };

function findChrome() {
  const cands = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean);
  for (const p of cands) if (existsSync(p)) return p;
  throw new Error('没找到 Chrome/Edge；设 CHROME_PATH');
}

function shoot(url, outPath, size, budget) {
  const chrome = findChrome();
  const profile = mkdtempSync(join(tmpdir(), 'spg-v7paper-'));
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--window-size=' + size, '--force-device-scale-factor=2', '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=' + (budget || 6500), '--user-data-dir=' + profile, '--screenshot=' + outPath, url,
  ];
  return new Promise((resolveShot, reject) => {
    const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (b) => { err += String(b); if (err.length > 16000) err = err.slice(-16000); });
    child.on('error', (e) => { rmSync(profile, { recursive: true, force: true }); reject(e); });
    child.on('close', (code) => {
      rmSync(profile, { recursive: true, force: true });
      if (code === 0 && existsSync(outPath)) resolveShot();
      else reject(new Error('Chrome 截图失败 code=' + code + '\n' + err.slice(-1200)));
    });
  });
}

/* ───────── 夹具：和真实 /state 的 journal/shop 投影同形 ───────── */
const T1 = new Date(2026, 8, 12, 10, 0, 0).getTime();
const T2 = new Date(2026, 8, 13, 10, 0, 0).getTime();
const T0 = new Date(2026, 7, 29, 10, 0, 0).getTime();
const ART = (name) => '/sharkpig-games/life/art/' + name;
const PHOTO = (id) => '/sharkpig-games/travel/photo/' + id + '.jpg';

const PCS = [
  { id: 'c:lisbon', kind: 'city', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', rarity: 'SR', at: T2, illustration: ART('postcard-lisbon.jpg'), photoSrc: PHOTO('lisbon') },
  { id: 'f:grandma', kind: 'companion', cityName: '里斯本', title: '织毛衣的奶奶', rarity: 'SR', at: T2, illustration: ART('friend-grandma.jpg'), photoSrc: '' },
  { id: 'p:lisbon', kind: 'photo', variant: 'photo', cityId: 'lisbon', cityName: '里斯本', title: '随手拍 · 海边的雾', rarity: 'R', at: T2, illustration: ART('photo-lisbon.jpg'), photoSrc: PHOTO('lisbon') },
  { id: 'o:ticket', kind: 'keepsake', cityName: '里斯本', title: '旧车票', rarity: 'R', at: T2, illustration: ART('object-ticket.jpg'), photoSrc: '' },
  { id: 'c:kyoto', kind: 'city', cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃', rarity: 'SR', at: T1, illustration: ART('postcard-kyoto.jpg'), photoSrc: PHOTO('kyoto') },
  { id: 'f:tram_cat', kind: 'companion', cityName: '京都', title: '电车上的橘猫', rarity: 'SR', at: T1, illustration: ART('friend-tram_cat.jpg'), photoSrc: '' },
  { id: 'c:paris', kind: 'city', cityId: 'paris', cityName: '巴黎', title: '河边的旧书摊', rarity: 'R', at: T0, illustration: ART('postcard-paris.jpg'), photoSrc: PHOTO('paris') },
];

const ENTRIES = [
  {
    /* 满载 + 真实长度文案（note 50 字 / lines 各约 30 字 / clue 两行 / reply + 便签） */
    id: 'j:T2:lisbon', tripId: 'T2', at: T2, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
    lines: ['雾太大，渔船还没回；我在海边站着，连自己的脚都快看不清。', '他掰了半根大玉米给我；我捧着，先闻了闻，才想起自己还没吃东西。'],
    note: '头一趟到利马，海边的雾比我想的厚；渔船没等到，大玉米先吃上了。渔夫说我站得离水太近，我往后退了半步，',
    clue: '第一次收录的明信片会变成邮票，攒着能扭到小生灵。',
    ticket: { code: 'TKT-000001', route: '里斯本 · 第 2 次' },
    cardIds: ['c:lisbon', 'f:grandma', 'p:lisbon', 'o:ticket'], copies: ['c:lisbon'],
    userNote: '路上小心，慢慢走。', reply: '你上回写的「路上小心，慢慢走。」，我看到了。',
  },
  {
    id: 'j:T1:kyoto', tripId: 'T1', at: T1, cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃',
    lines: ['风铃响了一下午。', '买了很小的一个风铃。'], note: '下次想带个小提灯。',
    clue: '带上四叶护身符，主明信片也许会稀有一点。',
    ticket: { code: 'TKT-000002', route: '京都 · 第 1 次' },
    cardIds: ['c:kyoto', 'f:tram_cat'], copies: [],
    reply: '你上回写的「慢慢走」，我看到了。',
  },
];
/* 真实线上数据形状：2 张卡、无便签/回信、note/lines/clue 都是长句 */
const REAL_ENTRY = Object.assign({}, ENTRIES[0], {
  id: 'j:T2:lima', tripId: 'T2', at: T2, cityId: 'lima', cityName: '利马', title: '海边的雾',
  cardIds: ['c:lima', 'f:fisher'], copies: [], userNote: undefined, reply: undefined,
});
delete REAL_ENTRY.userNote;
delete REAL_ENTRY.reply;
const REAL_PCS = PCS.concat([
  { id: 'c:lima', kind: 'city', cityId: 'lima', cityName: '利马', title: '海边的雾', rarity: 'SR', at: T2, illustration: ART('postcard-lima.jpg'), photoSrc: PHOTO('lima') },
  { id: 'f:fisher', kind: 'companion', cityName: '利马', title: '渔夫', rarity: 'SR', at: T2, illustration: ART('friend-grandma.jpg'), photoSrc: '' },
]);
/* 只有一张卡、没有便签/回信/短句的极简页：检查留白与降级 */
const MINIMAL_ENTRY = {
  id: 'j:T0:paris', tripId: 'T0', at: T0, cityId: 'paris', cityName: '巴黎', title: '河边的旧书摊',
  lines: ['塞纳河边的旧书摊，风把书页吹得哗哗响。'],
  ticket: { code: 'TKT-000003', route: '巴黎 · 第 1 次' },
  cardIds: ['c:paris'], copies: ['c:paris'],
};

const SHOP_ITEMS = [
  { id: 'bento_short', kind: 'bento', name: '饭团便当', price: 5, emoji: '🍙', desc: '走短一点：这趟会变成 24–36 小时的小远门。', effect: 'duration:short' },
  { id: 'bento_long', kind: 'bento', name: '丰盛便当', price: 10, emoji: '🍱', desc: '走远一点：这趟会变成 60–84 小时的长途。', effect: 'duration:long' },
  { id: 'camera', kind: 'tool', name: '小相机', price: 14, emoji: '📷', desc: '这趟会多带一张「随手拍」明信片。', effect: 'card:photo' },
  { id: 'lantern', kind: 'tool', name: '小提灯', price: 12, emoji: '🏮', desc: '这趟会多带一张「夜色」明信片。', effect: 'card:night' },
  { id: 'charm', kind: 'charm', name: '四叶护身符', price: 16, emoji: '🍀', desc: '这趟的主城市明信片稀有度升一档。', effect: 'rarity:up' },
];

const SCENES = [
  { name: 'journal', comp: 'journal', size: '820,780', bg: 'room' },
  { name: 'journal-short', comp: 'journal', size: '856,495', bg: 'room' },
  { name: 'journal-real', comp: 'journal', size: '820,780', bg: 'room', journal: { entries: [REAL_ENTRY, ENTRIES[1]] }, pcs: REAL_PCS },
  { name: 'journal-real-short', comp: 'journal', size: '856,495', bg: 'room', journal: { entries: [REAL_ENTRY, ENTRIES[1]] }, pcs: REAL_PCS },
  { name: 'journal-page2', comp: 'journal', size: '820,780', bg: 'room', journal: { entries: ENTRIES.slice(1) } },
  { name: 'journal-short-page2', comp: 'journal', size: '856,495', bg: 'room', journal: { entries: ENTRIES.slice(1) } },
  { name: 'journal-minimal', comp: 'journal', size: '820,780', bg: 'room', journal: { entries: [MINIMAL_ENTRY] } },
  { name: 'journal-short-minimal', comp: 'journal', size: '856,495', bg: 'room', journal: { entries: [MINIMAL_ENTRY] } },
  { name: 'journal-empty', comp: 'journal', size: '820,780', bg: 'room', journal: { entries: [] } },
  { name: 'journal-short-empty', comp: 'journal', size: '856,495', bg: 'room', journal: { entries: [] } },
  { name: 'shop', comp: 'shop', size: '820,780', bg: 'yard' },
  { name: 'shop-short', comp: 'shop', size: '856,495', bg: 'yard' },
  { name: 'shop-selected', comp: 'shop', size: '820,780', bg: 'yard', steps: ['[data-v7-shop-pick="camera"]'] },
  { name: 'shop-short-selected', comp: 'shop', size: '856,495', bg: 'yard', steps: ['[data-v7-shop-pick="camera"]'] },
  { name: 'shop-bought', comp: 'shop', size: '820,780', bg: 'yard', budget: 1650, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]'] },
  { name: 'shop-short-bought', comp: 'shop', size: '856,495', bg: 'yard', budget: 1650, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]'] },
  { name: 'shop-flying', comp: 'shop', size: '820,780', bg: 'yard', budget: 1070, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]'] },
  { name: 'shop-remove', comp: 'shop', size: '820,780', bg: 'yard', budget: 1950, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]', '[data-v7-shop-remove="tool"]'] },
  { name: 'shop-full', comp: 'shop', size: '820,780', bg: 'yard', budget: 1900, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]', '[data-v7-shop-pick="lantern"]'] },
  { name: 'shop-short-full', comp: 'shop', size: '856,495', bg: 'yard', budget: 1900, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]', '[data-v7-shop-pick="lantern"]'] },
  { name: 'shop-poor', comp: 'shop', size: '820,780', bg: 'yard', wallet: 3, budget: 1900, steps: ['[data-v7-shop-pick="camera"]', '[data-v7-shop-bag-btn="camera"]'] },
  { name: 'shop-empty-wallet', comp: 'shop', size: '820,780', bg: 'yard', wallet: 0, budget: 1900, steps: ['[data-v7-shop-jar]'] },
  { name: 'mailbox', comp: 'mailbox', size: '820,780', bg: 'yard', status: 'away', unseen: 0 },
  { name: 'mailbox-short', comp: 'mailbox', size: '856,495', bg: 'yard', status: 'away', unseen: 0 },
  { name: 'mailbox-home', comp: 'mailbox', size: '820,780', bg: 'yard', status: 'home', unseen: 2 },
  { name: 'mailbox-home-short', comp: 'mailbox', size: '856,495', bg: 'yard', status: 'home', unseen: 2 },
  { name: 'mailbox-empty', comp: 'mailbox', size: '820,780', bg: 'yard', status: 'home', unseen: 0, journal: { entries: [] } },
  { name: 'mailbox-sent', comp: 'mailbox', size: '820,780', bg: 'yard', status: 'away', unseen: 0, budget: 1700, steps: [{ fill: '[data-v7-mail-input]', text: '路上凉，记得把围巾围好。' }, '[data-v7-mail-send]'] },
  { name: 'mailbox-sent-short', comp: 'mailbox', size: '856,495', bg: 'yard', status: 'away', unseen: 0, budget: 1700, steps: [{ fill: '[data-v7-mail-input]', text: '路上凉，记得把围巾围好。' }, '[data-v7-mail-send]'] },
];

const CSS = `
html,body{margin:0;height:100%;overflow:hidden;background:#241a10}
body{background-size:cover;background-position:center;background-repeat:no-repeat}
#root{position:relative;width:100%;height:100%}
`;

function pageOf(scene) {
  const fixture = {
    scene: scene.name,
    comp: scene.comp,
    entries: (scene.journal || { entries: ENTRIES }).entries,
    pcs: scene.pcs || PCS,
    shop: { wallet: scene.wallet != null ? scene.wallet : 23, items: SHOP_ITEMS, pack: { bento: null, tool: null, charm: null } },
    steps: scene.steps || [],
    status: scene.status || 'home',
    unseen: scene.unseen != null ? scene.unseen : (scene.status === 'away' ? 0 : 1),
  };
  const bg = scene.bg === 'yard' ? '/bg/yard' : '/bg/room';
  const bodyStyle = `background-image:url('${bg}')`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${scene.name}</title>
<style>${CSS}</style><style id="v7css"></style></head>
<body style="${bodyStyle}"><div id="root"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script>window.API='/sharkpig-games';window.PANEL_CSS='';window.h=React.createElement;</script>
<script src="/part/38-paper-v7.js"></script>
<script>document.getElementById('v7css').textContent=window.PANEL_CSS;</script>
<script src="/part/89e-journal-v7.js"></script>
<script src="/part/89f-shop-v7.js"></script>
<script src="/part/89g-mailbox-v7.js"></script>
<script>
(function(){
  var F = ${JSON.stringify(fixture)};
  var T1 = ${T1}, T2 = ${T2}, T0 = ${T0};
  var state = { entries: F.entries, shop: JSON.parse(JSON.stringify(F.shop)), pcs: F.pcs, journal: { entries: F.entries } };
  function clone(x){ return JSON.parse(JSON.stringify(x)); }
  var act = async function(path, body){
    await new Promise(function(r){ setTimeout(r, 90); });
    window.ACT_CALLS = window.ACT_CALLS || []; window.ACT_CALLS.push({ path: path, body: clone(body || {}) });
    if (path === '/life/shop') {
      var sh = state.shop;
      if (body.action === 'buy') {
        var it = sh.items.filter(function(x){ return x.id === body.id; })[0];
        if (!it) return { ok:false, reason:'bad-item' };
        var slot = it.slot || it.kind;
        if (sh.pack[slot]) return { ok:false, reason:'slot-busy' };
        if (sh.wallet < it.price) return { ok:false, reason:'no-clover' };
        sh.wallet -= it.price; sh.pack[slot] = it.id;
        return { ok:true, shop: clone(sh) };
      }
      if (body.action === 'remove') {
        var cur = sh.pack[body.slot];
        if (!cur) return { ok:false, reason:'slot-empty' };
        var itm = sh.items.filter(function(x){ return x.id === cur; })[0];
        sh.pack[body.slot] = null;
        if (itm) sh.wallet += itm.price;
        return { ok:true, shop: clone(sh) };
      }
      return { ok:false, reason:'bad-action' };
    }
    if (path === '/life/journal-note') {
      var e = state.entries.filter(function(x){ return x.id === body.entryId; })[0];
      if (!e) return { ok:false, reason:'bad-entry' };
      if (body.text) e.userNote = body.text; else delete e.userNote;
      return { ok:true, entry: clone(e) };
    }
    if (path === '/life/journal-collage') { return { ok:true, entry: { id: body.entryId, collage: body.collage } }; }
    return { ok:true };
  };
  function propsFor(){
    var base = { act: act, onClose: function(){ window.__closed = (window.__closed || 0) + 1; }, onSay: function(t){ window.__said = t; } };
    if (F.comp === 'journal') {
      return Object.assign(base, {
        journal: state.journal, pcs: F.pcs, initialPage: F.initialPage || 0,
        onOpenCard: function(pc, page){ window.__opened = { pc: pc.id, page: page }; },
      });
    }
    if (F.comp === 'shop') return Object.assign(base, { shop: state.shop, wallet: state.shop.wallet });
    return Object.assign(base, {
      journal: state.journal, pcs: F.pcs, caps: null, stamps: 11, wallet: state.shop.wallet, shop: state.shop,
      st: { secondLife: { journal: state.journal, shop: state.shop, status: F.status, away: F.status === 'away', unseenReturns: F.unseen, returns: F.unseen ? [{ id: 'r1', seen: false }] : [] } },
      unseenReturns: F.unseen,
    });
  }
  var C = F.comp === 'journal' ? window.TwJournalBookV7 : F.comp === 'shop' ? window.TwShopBookV7 : window.TwMailboxV7;
  if (typeof C !== 'function') { document.body.innerHTML = '<pre style="color:#f88;padding:20px">missing component ' + F.comp + '</pre>'; return; }
  var root = ReactDOM.createRoot(document.getElementById('root'));
  root.render(h(C, propsFor()));
  if (location.search.indexOf('probe=1') >= 0) {
    var PT = Number(new URLSearchParams(location.search).get('pt') || 4200);
    setTimeout(function(){
      var stage = document.querySelector('[data-v7-journal-stage]');
      var sr = stage ? stage.getBoundingClientRect() : null;
      var th = document.querySelector('.tw7-thread');
      var thp = th ? th.querySelector('path') : null;
      var thr = th ? th.getBoundingClientRect() : null;
      var rootEl = document.querySelector('[data-v5-overlay]');
      var out = { vw: window.innerWidth, vh: window.innerHeight, pt: PT, now: Math.round(performance.now()), search: location.search,
        rootAttrs: rootEl ? { overlay: rootEl.getAttribute('data-v5-overlay'), wallet: rootEl.getAttribute('data-v5-shop-wallet'), selected: rootEl.getAttribute('data-v7-shop-selected'), busy: rootEl.getAttribute('data-v7-shop-busy') } : null,
        shop: { num: (document.querySelector('[data-v7-shop-wallet-num]') || {}).textContent || '', note: (document.querySelector('[data-v5-shop-note]') || {}).textContent || '', slots: Array.from(document.querySelectorAll('[data-v5-shop-slot]')).map(function (x) { return x.getAttribute('data-v5-shop-slot') + ':' + x.getAttribute('data-v5-shop-slot-item'); }),
          flyers: Array.from(document.querySelectorAll('.tw7-fly')).map(function (x) { var r = x.getBoundingClientRect(); var c = getComputedStyle(x); return { x: Math.round(r.x), y: Math.round(r.y), op: c.opacity, anim: c.animationName, left: x.style.left, top: x.style.top }; }),
          aftercount: document.querySelectorAll('[data-shop-id]').length },
        stage: sr ? { x: sr.x, y: sr.y, w: sr.width, h: sr.height } : null,
        thread: th ? { d: thp ? thp.getAttribute('d') : '', rect: thr ? { x: Math.round(thr.x), y: Math.round(thr.y), w: Math.round(thr.width), h: Math.round(thr.height) } : null, z: getComputedStyle(th).zIndex, stroke: thp ? getComputedStyle(thp).stroke : '' } : null,
        pieces: [] };
      document.querySelectorAll('[data-v7-piece]').forEach(function(el){
        var r = el.getBoundingClientRect(); var cs = getComputedStyle(el);
        out.pieces.push({ id: el.getAttribute('data-v7-piece'), kind: el.getAttribute('data-v7-kind'), left: el.style.left, top: el.style.top, z: el.style.zIndex, cls: el.className.split(' ').slice(0,3).join(' '), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), pos: cs.position, display: cs.display });
      });
      var pre = document.createElement('pre'); pre.id = 'probe'; pre.textContent = JSON.stringify(out);
      document.body.appendChild(pre);
    }, 4200);
  }
  // 可选步骤：点击 / 填字
  var steps = F.steps || [];
  var si = 0;
  function step() {
    if (si >= steps.length) { window.__stepsDone = true; return; }
    var s = steps[si++];
    try {
      if (typeof s === 'string') {
        var el = document.querySelector(s);
        if (el) el.click();
      } else if (s && s.fill) {
        var ta = document.querySelector(s.fill);
        if (ta) {
          var proto = ta.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
          var setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
          setter.call(ta, s.text);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
    } catch (e) { window.__stepErr = String(e); }
    setTimeout(step, 260);
  }
  setTimeout(step, 450);
})();
</script></body></html>`;
}

async function sendFile(res, file) {
  try {
    const st = await statAsync(file);
    if (!st.isFile()) throw new Error('not file');
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFileAsync(file));
  } catch { res.writeHead(404); res.end('not found'); }
}

async function main() {
  const dumpArg = process.argv.find((a) => a.startsWith('--dump='));
  const dumpScene = dumpArg ? dumpArg.slice(7) : '';
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean) : null;
  const scenes = only ? SCENES.filter((s) => only.includes(s.name) || (only.includes('all'))) : SCENES;
  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      if (u.pathname === '/page' || u.pathname === '/') {
        const sc = scenes.find((x) => x.name === (u.searchParams.get('scene') || '')) || scenes[0];
        res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
        return res.end(pageOf(sc));
      }
      if (u.pathname === '/react.js') return sendFile(res, join(ROOT, 'test', 'harness', 'react.js'));
      if (u.pathname === '/react-dom.js') return sendFile(res, join(ROOT, 'test', 'harness', 'react-dom.js'));
      if (u.pathname === '/bg/room') return sendFile(res, join(ROOT, 'assets', 'travel', 'v5', 'room-v5.jpg'));
      if (u.pathname === '/bg/yard') return sendFile(res, join(ROOT, 'assets', 'travel', 'yard.jpg'));
      if (u.pathname.startsWith('/part/')) {
        const n = decodeURIComponent(u.pathname.slice(6));
        if (!/^(38-paper-v7|89e-journal-v7|89f-shop-v7|89g-mailbox-v7)\.js$/.test(n)) { res.writeHead(404); return res.end(); }
        return sendFile(res, join(PARTS, n));
      }
      if (u.pathname.startsWith('/sharkpig-games/life/art/')) {
        const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/life/art/'.length));
        if (!/^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png)$/i.test(name)) { res.writeHead(404); return res.end(); }
        for (const dir of ['v7', 'v5', 'v3']) {
          const f = join(ROOT, 'assets', 'travel', dir, name);
          if (existsSync(f)) return sendFile(res, f);
        }
        return sendFile(res, join(ROOT, 'assets', 'travel', name));
      }
      if (u.pathname.startsWith('/sharkpig-games/travel/photo/')) {
        const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/travel/photo/'.length));
        if (!/^[a-z0-9][a-z0-9-]*\.jpg$/.test(name)) { res.writeHead(404); return res.end(); }
        return sendFile(res, join(ROOT, 'assets', 'travel', 'photos', name));
      }
      if (u.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
      res.writeHead(404); res.end('not found');
    } catch { res.writeHead(500); res.end('err'); }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    if (dumpScene) {
      const sc = scenes.find((x) => x.name === dumpScene) || scenes[0];
      const chrome = findChrome();
      const profile = mkdtempSync(join(tmpdir(), 'spg-v7paper-dump-'));
      // --dump-dom 的视口 = window-size 减去窗口边框；补上 (18,96) 让它与 --screenshot 的视口一致
      const sz = (sc.size || '820,780').split(',').map(Number);
      const dumpSize = (sz[0] + 18) + ',' + (sz[1] + 96);
      const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--window-size=' + dumpSize,
        '--force-device-scale-factor=2', '--virtual-time-budget=6000', '--user-data-dir=' + profile, '--dump-dom', base + '/page?scene=' + encodeURIComponent(sc.name) + '&probe=1&pt=' + (process.argv.find((a) => a.startsWith('--pt=')) || '--pt=1100').slice(5)];
      const child = spawn(chrome, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = ''; let err = '';
      child.stdout.on('data', (b) => { out += String(b); });
      child.stderr.on('data', (b) => { err += String(b); });
      await new Promise((ok) => child.on('close', ok));
      rmSync(profile, { recursive: true, force: true });
      const m = /<pre id="probe">([\s\S]*?)<\/pre>/.exec(out);
      console.log(m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : out.slice(0, 4000) + '\n--ERR--\n' + err.slice(-3000));
      return;
    }
    for (const s of scenes) {
      const out = join(HERE, s.name + '.png');
      if (existsSync(out)) unlinkSync(out);
      await shoot(base + '/page?scene=' + encodeURIComponent(s.name), out, s.size || '820,780', s.budget);
      console.log('✓ ' + s.name + '.png  (' + (s.size || '820,780') + (s.budget ? ', budget ' + s.budget : '') + ')');
    }
  } finally {
    await new Promise((ok) => server.close(ok));
  }
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
