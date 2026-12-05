#!/usr/bin/env node
/**
 * inspect.mjs —— 页面探针（Chrome DevTools Protocol，从外部连浏览器）
 *
 * 为什么不用在插件里塞代码：诊断属于"工具"，不属于"产品"。
 * 这个脚本自己拉起一个带调试端口的 Chrome 打开真实页面，用 CDP 在运行时读/注入，
 * 插件侧不需要任何 debug 代码（`?spgdebug=1` 只是让自检台心跳开起来，默认是关的）。
 *
 * 用法：
 *   node scripts/inspect.mjs                    # 快照：页面/宠物/叠层/控制台/网络
 *   node scripts/inspect.mjs --shot out.png     # 同时截图
 *   node scripts/inspect.mjs --probe 1010,300   # 命中测试：那个点上最上层是谁
 *   node scripts/inspect.mjs --eval "1+1"       # 在页面里求值并打印
 *   node scripts/inspect.mjs --watch 8          # 盯 8 秒控制台 + 网络 + 叠层
 *   node scripts/inspect.mjs --json             # 机器可读
 *
 * 判读要点：
 *   · 页面里没有 .dsh-pet-root → dsh-pet 没加载（本工具与插件无关，先查桌宠本体）
 *   · --probe 在食物位置返回 dsh-pet-* → 浮层被宠物盖住（层叠上下文问题）
 *   · 控制台有 js-error → 面板渲染崩了（PanelBoundary 会兜底成红色小块）
 *   · 网络里 client.js 的 size 与仓库不符 → 跑的是旧 bundle
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const argv = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const has = (name) => args.includes('--' + name);
const URL_ = argv('url', 'http://127.0.0.1:3080/?spgdebug=1');
const ATTACH = has('attach');            // 连已开调试端口的 Chrome（带登录态，最省事）
const DEBUG_PORT = Number(argv('port', '9222')) || 9222;
const MATCH = argv('match', '127.0.0.1:3080');   // attach 时认哪个标签页（staging 用 --match 127.0.0.1:3099）
const SHOT = argv('shot', '');
const PROBE = argv('probe', '');
const EVAL = argv('eval', '');
const WATCH = Number(argv('watch', '0')) || 0;
const JSON_OUT = has('json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (s) => { if (!JSON_OUT) console.log(s); };

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cands = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const p of cands) {
    try { readFileSync(p); return p; } catch { /* next */ }
  }
  throw new Error('找不到 Chrome（用 CHROME_PATH 指定）');
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.console = [];
    this.network = [];
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: res, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else res(msg.result);
        return;
      }
      if (this._onEvent) this._onEvent(msg);
    });
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rej(new Error(method + ' 超时'));
        }
      }, 15000);
    });
  }

  async evaluate(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true, userGesture: true,
    });
    if (r.exceptionDetails) {
      throw new Error('页面求值异常：' + (r.exceptionDetails.text || '') + ' ' +
        ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || ''));
    }
    return r.result && r.result.value;
  }
}

const tempProfile = mkdtempSync(join(tmpdir(), 'spg-inspect-'));
let chrome = null;
if (!ATTACH) {
  chrome = spawn(findChrome(), [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', '--user-data-dir=' + tempProfile,
    '--window-size=1280,800', URL_,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
}

let exited = false;
const kill = () => {
  if (exited) return;
  exited = true;
  try { chrome && chrome.kill('SIGKILL'); } catch { /* ignore */ }
  try { chrome && chrome.stderr && chrome.stderr.destroy(); } catch { /* ignore */ }
  try { chrome && chrome.stdout && chrome.stdout.destroy(); } catch { /* ignore */ }
  try { rmSync(tempProfile, { recursive: true, force: true }); } catch { /* ignore */ }
};
process.on('exit', kill);

const wsUrl = ATTACH
  ? await (async () => {
      // 连用户已经登录的那个 Chrome：/json/list 会列出所有 tab
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      const tab = list.find((t) => t.type === 'page' && (t.url || '').includes(MATCH));
      if (!tab) {
        throw new Error('端口 ' + DEBUG_PORT + ' 上没有匹配「' + MATCH + '」的标签页。' +
          '请用调试端口启动 Chrome：chrome.exe --remote-debugging-port=9222 然后再打开 DSH；' +
          'staging 用 --match 127.0.0.1:3099。');
      }
      return tab.webSocketDebuggerUrl;
    })()
  : await new Promise((res, rej) => {
      let buf = '';
      const timer = setTimeout(() => rej(new Error('等 DevTools 端口超时：' + buf.slice(-400))), 20000);
      chrome.stderr.on('data', (d) => {
        buf += d.toString();
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(timer); res(m[1]); }
      });
    });

const port = new URL(wsUrl).port || String(DEBUG_PORT);
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = targets.find((t) => t.type === 'page') || targets[0];
if (!page) throw new Error('没有可连的页面目标');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('CDP WebSocket 连接失败')), { once: true });
});
const cdp = new Cdp(ws);
cdp._onEvent = (msg) => {
  if (msg.method === 'Runtime.consoleAPICalled') {
    cdp.console.push({
      at: Date.now(),
      type: msg.params.type,
      text: (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300),
    });
  } else if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails || {};
    cdp.console.push({ at: Date.now(), type: 'exception', text: String(d.text || '') + ' ' + String((d.exception && d.exception.description) || '') });
  } else if (msg.method === 'Network.responseReceived') {
    const r = msg.params.response;
    if (/sharkpig-games|\/feed|\/state|client\.js/.test(r.url)) {
      cdp.network.push({ at: Date.now(), url: r.url.replace(/^https?:\/\/[^/]+/, ''), status: r.status, type: msg.params.type });
    }
  }
};

await Promise.all([
  cdp.send('Runtime.enable'),
  cdp.send('Log.enable'),
  cdp.send('Page.enable'),
  cdp.send('Network.enable'),
]);

// 等页面把插件挂上（最多 12 秒）
let ready = false;
for (let i = 0; i < 40; i += 1) {
  await sleep(300);
  try {
    ready = await cdp.evaluate("!!(document.querySelector('.dsh-pet-root') || document.querySelector('.spg'))");
  } catch { ready = false; }
  if (ready) break;
}
await sleep(1200);   // 让首屏动画/请求落定

// 自启模式的常见坑：DSH 要 cookie 登录态，新 profile 会被 401 挡在门外
if (!ATTACH) {
  const bodyText = await cdp.evaluate('document.body ? document.body.innerText.slice(0, 200) : ""').catch(() => '');
  if (/authentication required/i.test(String(bodyText))) {
    console.error('\n✗ 这个 Chrome 没有 DSH 的登录态（页面返回 401）。三种办法：\n' +
      '  1) 用已登录的 Chrome 开调试端口，再用 --attach：\n' +
      '     chrome.exe --remote-debugging-port=9222   （然后正常打开 DSH）\n' +
      '     node scripts/inspect.mjs --attach\n' +
      '  2) 把 dsh web 打印的完整 URL（带 ?token=…）传给 --url\n' +
      '  3) 只想看服务端/宠物侧：node scripts/timeline.mjs 和 scripts/debug.ps1（不需要登录态）\n');
    kill();
    process.exit(2);
  }
}

const snap = await cdp.evaluate(`(() => {
  const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; };
  const pet = document.querySelector('.dsh-pet-root');
  const hit = document.querySelector('.dsh-pet-hit');
  const scripts = [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src')).filter((s) => /plugin|client/.test(s || ''));
  const res = performance.getEntriesByType('resource')
    .filter((e) => /client\\.js/.test(e.name))
    .map((e) => ({ name: e.name.replace(/^https?:\\/\\/[^/]+/, ''), size: e.transferSize || e.encodedBodySize || 0 }));
  return {
    href: location.href,
    title: document.title,
    pet: r(pet), hit: r(hit), petLabel: hit && hit.getAttribute('aria-label'),
    panels: document.querySelectorAll('.spg').length,
    fly: document.querySelectorAll('.spg-fly').length,
    toast: (document.querySelector('.spg-toastfixed') || {}).textContent || '',
    scripts, clientRes: res,
    dbg: window.__spgDbg ? { caps: window.__spgDbg.caps, poll: window.__spgDbg.poll, events: (window.__spgDbg.events || []).slice(-8) } : null,
  };
})()`);

const getState = async (p) => {
  try { return await (await fetch('http://127.0.0.1:3080' + p, { signal: AbortSignal.timeout(4000) })).json(); } catch { return null; }
};
const srv = await getState('/sharkpig-games/state');
const petState = await getState('/dsh-pet-7340/state');

const result = {
  url: URL_,
  pageReady: ready,
  page: snap,
  server: srv ? { phase: srv.phase, mood: srv.canteen && srv.canteen.mood && srv.canteen.mood.code, build: srv.debug && srv.debug.build && srv.debug.build.client } : null,
  pet: petState ? {
    clip: (() => {
      const leaf = ((petState.pets || {}).sharkpig1 || {}).anim || {};
      const d = leaf.data || {};
      return d.url ? decodeURIComponent(String(d.url).split('/').pop()).split('.webm')[0] : (d.name || '');
    })(),
    lock: ((petState.pets || {}).sharkpig1 || {}).lock && ((petState.pets || {}).sharkpig1 || {}).lock.data,
  } : null,
  console: cdp.console.slice(-25),
  network: cdp.network.slice(-25),
};

if (EVAL) {
  try { result.eval = await cdp.evaluate(EVAL); } catch (err) { result.evalError = String(err.message || err); }
}

if (PROBE) {
  const [px, py] = String(PROBE).split(',').map(Number);
  if (Number.isFinite(px) && Number.isFinite(py)) {
    result.probe = await cdp.evaluate(`(() => {
      const el = document.elementFromPoint(${px}, ${py});
      const chain = [];
      let cur = el;
      while (cur && chain.length < 6) {
        const cs = getComputedStyle(cur);
        chain.push({ tag: cur.tagName, cls: String(cur.className || '').slice(0, 60), z: cs.zIndex, pos: cs.position });
        cur = cur.parentElement;
      }
      return { at: [${px}, ${py}], hit: el ? (el.className || el.tagName) : null, chain };
    })()`);
  }
}

if (WATCH > 0) {
  const t0 = Date.now();
  while (Date.now() - t0 < WATCH * 1000) {
    await sleep(300);
    try {
      const live = await cdp.evaluate("({fly: document.querySelectorAll('.spg-fly').length, toast: (document.querySelector('.spg-toastfixed')||{}).textContent||''})");
      if (live.fly || live.toast) result.watch = (result.watch || []).concat([{ t: Math.round((Date.now() - t0) / 100) / 10, ...live }]);
    } catch { /* ignore */ }
  }
}

if (SHOT) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const dst = resolve(SHOT);
  writeFileSync(dst, Buffer.from(shot.data, 'base64'));
  result.screenshot = dst;
}

if (JSON_OUT) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log('== 页面 ==');
  console.log('  ready=' + result.pageReady + '  ' + result.page.title + '  ' + result.page.href);
  console.log('  宠物框=' + JSON.stringify(result.page.pet) + '  aria=' + result.page.petLabel);
  console.log('  面板=' + result.page.panels + ' 叠层=' + result.page.fly + ' toast=' + JSON.stringify(result.page.toast));
  console.log('  客户端资源=' + JSON.stringify(result.page.clientRes));
  console.log('  自检台=' + (result.page.dbg ? '开（' + (result.page.dbg.caps || []).length + ' 条能力）' : '关（地址加 ?spgdebug=1 可开）'));
  console.log('== 服务端 ==');
  console.log('  ' + JSON.stringify(result.server));
  console.log('== 宠物 ==');
  console.log('  ' + JSON.stringify(result.pet));
  if (result.probe) {
    console.log('== 命中测试 ' + PROBE + ' ==');
    console.log('  最上层=' + result.probe.hit);
    for (const c of result.probe.chain) console.log('    ' + c.tag + ' .' + c.cls + '  z=' + c.z + ' ' + c.pos);
  }
  if (EVAL) console.log('== eval ==\n  ' + JSON.stringify(result.eval ?? result.evalError));
  const bad = result.console.filter((c) => c.type === 'exception' || c.type === 'error');
  console.log('== 控制台 ==');
  console.log('  ' + (result.console.length ? result.console.length + ' 条（错误 ' + bad.length + '）' : '无'));
  for (const c of bad.slice(-5)) console.log('  ✗ ' + c.type + ': ' + c.text);
  console.log('== 网络 ==');
  console.log('  ' + (result.network.length ? result.network.map((n) => n.status + ' ' + n.url).join('\n  ') : '无'));
}

kill();
try { ws.close(); } catch { /* ignore */ }
process.exit(0);
