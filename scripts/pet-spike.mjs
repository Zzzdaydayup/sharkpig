#!/usr/bin/env node
/**
 * pet-spike.mjs —— 桌宠新地基 P0 可行性探针（只读 + 临时节点，跑完自清）
 *
 * 回答三件事，全部要现场证据，不靠"应该可以"：
 *   Q1 DSH 给浏览器侧插件暴露了哪些全局入口（只打印键名，不打印值）；
 *   Q2 自建 DOM 上的右键会不会被 DSH 抢走；DSH 宿主菜单是不是按目标触发；
 *   Q3 position:fixed + 高 z-index + pointer-events:none 的覆盖层能否常驻、
 *      点击能否穿透、会话/面板切换后是否还在、Shadow DOM 能否隔离样式。
 *
 * 用法：
 *   node scripts/pet-spike.mjs                         # 自拉无头 Chrome 打开 127.0.0.1:3080
 *   node scripts/pet-spike.mjs --token <dsh web 的 token>
 *   node scripts/pet-spike.mjs --url "http://127.0.0.1:3080/?token=..."
 *   node scripts/pet-spike.mjs --attach                # 连已开 9222 调试端口的 Chrome
 *   node scripts/pet-spike.mjs --json                  # 机器可读
 *   node scripts/pet-spike.mjs --shot out.png          # 指定截图路径（默认放临时目录）
 *
 * 纪律：
 *   · 只注入临时 DOM，不写 localStorage / sessionStorage / Cookie，不改宿主 React 树；
 *   · 正常路径删掉全部探针节点、关闭菜单、断开 CDP；异常路径也随临时浏览器一起销毁；
 *   · 不调用任何产品接口，不碰用户存档。
 *
 * 判读：
 *   · q3.overlay.clickThrough.activeElement 是输入框 → 红色方块"看得见但点击穿透"；
 *   · q2.ownMenu.handlerFired=true 且 hostMenuOpened=false → 自建菜单不会被宿主抢；
 *   · q3.panelSwitch.squareStillConnected=true 且 petRootStillConnected=true
 *     → 自建 DOM 不会被 React 卸载；用 shell.overlay 挂的 dsh-pet 也活着。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const argv = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const has = (name) => args.includes('--' + name);

const ATTACH = has('attach');
const DEBUG_PORT = Number(argv('port', '9222')) || 9222;
const TOKEN = argv('token', process.env.DSH_WEB_TOKEN || '');
const RAW_URL = argv('url', 'http://127.0.0.1:3080/');
const SHOT = argv('shot', '');
const JSON_OUT = has('json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => { if (!JSON_OUT) console.log(s); };

/** 给启动 URL 补 token；已经有 token 就不动。 */
function withToken(url, token) {
  if (!token || /[?&]token=/.test(url)) return url;
  const u = new URL(url);
  u.searchParams.set('token', token);
  return u.toString();
}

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
    this.events = [];
    this.console = [];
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
      this.events.push(msg);
      if (msg.method === 'Runtime.consoleAPICalled') {
        const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 240);
        this.console.push({ type: msg.params.type, text });
        if (this.console.length > 40) this.console.shift();
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const d = msg.params.exceptionDetails || {};
        this.console.push({ type: 'exception', text: String(d.text || '') + ' ' + String((d.exception && d.exception.description) || '') });
        if (this.console.length > 40) this.console.shift();
      }
    });
  }

  send(method, params = {}, timeoutMs = 20000) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rej(new Error(method + ' 超时'));
        }
      }, timeoutMs);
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

  /** 真鼠标事件（带坐标，浏览器会走真实命中测试）。 */
  async mouse(x, y, button = 'left') {
    const buttons = button === 'right' ? 2 : 1;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons, clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons, clickCount: 1 });
  }

  async key(key, code, vk) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
  }
}

// ---------------------------------------------------------------------------
// 拉起页面
// ---------------------------------------------------------------------------
const URL_ = withToken(RAW_URL, TOKEN);
const tempProfile = ATTACH ? '' : mkdtempSync(join(tmpdir(), 'spg-pet-spike-'));
let chrome = null;

if (!ATTACH) {
  chrome = spawn(findChrome(), [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', '--user-data-dir=' + tempProfile,
    '--window-size=1440,900', '--force-device-scale-factor=1', URL_,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
}

let exited = false;
const removeProfile = () => {
  if (!tempProfile) return;
  try { rmSync(tempProfile, { recursive: true, force: true }); } catch { /* Chrome 可能还攥着句柄 */ }
};
const kill = () => {
  if (exited) return;
  exited = true;
  try { chrome && chrome.kill(); } catch { /* ignore */ }
  try { chrome && chrome.stderr && chrome.stderr.destroy(); } catch { /* ignore */ }
  try { chrome && chrome.stdout && chrome.stdout.destroy(); } catch { /* ignore */ }
};
process.on('exit', () => { kill(); removeProfile(); });
/** 杀 Chrome 后重试删临时 profile：Windows 上子进程/杀软会晚几百毫秒才释放句柄。 */
const disposeAndWait = async () => {
  kill();
  if (!tempProfile) return;
  for (let i = 0; i < 12; i += 1) {
    await sleep(300);
    removeProfile();
    if (!existsSync(tempProfile)) return;
  }
};

const wsUrl = ATTACH
  ? await (async () => {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      const tab = list.find((t) => t.type === 'page' && /127\.0\.0\.1:3080/.test(t.url || ''));
      if (!tab) {
        throw new Error('端口 ' + DEBUG_PORT + ' 上没有 3080 的标签页。' +
          '用 chrome.exe --remote-debugging-port=9222 启动已登录的 Chrome，或去掉 --attach 让探针自己拉起。');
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
const page = targets.find((t) => t.type === 'page' && /127\.0\.0\.1:3080/.test(t.url || '')) ||
  targets.find((t) => t.type === 'page' && !/devtools/.test(t.url || '')) ||
  targets.find((t) => t.type === 'page');
if (!page) throw new Error('没有可连的页面目标');

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', () => rej(new Error('CDP WebSocket 连接失败')), { once: true });
});
const cdp = new Cdp(ws);
await Promise.all([
  cdp.send('Runtime.enable'),
  cdp.send('Log.enable'),
  cdp.send('Page.enable'),
  cdp.send('Network.enable'),
]);

// 等 DSH 挂上：有 #root、有 boot 全局、有 root slot。最多 20 秒。
let ready = false;
for (let i = 0; i < 67; i += 1) {
  await sleep(300);
  try {
    ready = await cdp.evaluate("!!(document.querySelector('#root') && window.__DSH_BOOT_READY__ && document.querySelector('[data-slot=\"root\"]'))");
  } catch { ready = false; }
  if (ready) break;
}
await sleep(1500); // 首屏请求/插件激活落定

const bodyText = await cdp.evaluate('document.body ? document.body.innerText.slice(0, 300) : ""').catch(() => '');
if (!ready || /authentication required/i.test(String(bodyText))) {
  console.error('\n✗ 页面没进 DSH（可能缺登录态）。两种办法：\n' +
    '  1) 从 `dsh web` 启动输出里取 `?token=...`，用 --token 或 --url 传给探针；\n' +
    '  2) 用已登录的 Chrome 开 9222 调试端口，再跑 `node scripts/pet-spike.mjs --attach`。\n');
  await disposeAndWait();
  process.exit(2);
}

// ---------------------------------------------------------------------------
// 0. 现场基线 & Q1：window 全局入口（只取键名）
// ---------------------------------------------------------------------------
const baseline = await cdp.evaluate(`(async () => {
  const dshGlobals = Object.getOwnPropertyNames(window)
    .filter((k) => /^__DSH/.test(k) || k === '__ModuleLoader__' || /cordis/i.test(k))
    .sort();
  const boot = window.__DSH_BOOT__;
  const ids = boot && Array.isArray(boot.entries) ? boot.entries.map((e) => e.id) : [];
  // boot-ready 是 { promise, resolve, reject }。它 resolve 出来的值才是
  // "对外暴露的根对象"；实测是 undefined，说明没有可复用的 Cordis 根 ctx。
  const ready = window.__DSH_BOOT_READY__;
  let readyValue;
  try {
    readyValue = await Promise.race([ready.promise, new Promise((r) => setTimeout(() => r('__timeout__'), 1000))]);
  } catch { readyValue = '__rejected__'; }
  const bootReady = ready ? {
    keys: Object.keys(ready),
    isPromise: !!(ready.promise && typeof ready.promise.then === 'function'),
    resolvedType: typeof readyValue,
    resolvedIsUndefined: readyValue === undefined,
  } : null;
  return {
    bootReady,
    href: location.href,
    title: document.title,
    dshGlobals,
    boot: {
      present: !!boot,
      rev: boot && boot.rev,
      entryCount: ids.length,
      relevantEntries: ids.filter((id) => /(context-menu|connection|session-controller|client-ui-session|client-ui-layout|client-ui-renderer|client-modules|dsh-pet)/.test(id)),
    },
    moduleLoader: window.__ModuleLoader__ ? {
      keys: Object.keys(window.__ModuleLoader__),
      mode: window.__ModuleLoader__.mode,
      pending: Array.isArray(window.__ModuleLoader__.pendingQueue) ? window.__ModuleLoader__.pendingQueue.length : null,
    } : null,
    timeOrigin: performance.timeOrigin,
    navEntries: performance.getEntriesByType('navigation').length,
    viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
    rootSlots: document.querySelectorAll('[data-slot="root"]').length,
    bodyChildren: document.body.children.length,
    hasPetRoot: !!document.querySelector('.dsh-pet-root'),
  };
})()`);

// dsh-pet 的覆盖层祖先 = DSH 的 shell.overlay 容器；记下它的层叠事实。
const hostOverlayFacts = await cdp.evaluate(`(() => {
  const D = (el) => {
    if (!el) return null;
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    return {
      tag: el.tagName, cls: String(el.className || '').slice(0, 90),
      position: s.position, zIndex: s.zIndex, pointerEvents: s.pointerEvents,
      rect: [b.left, b.top, b.width, b.height].map((n) => Math.round(n)),
    };
  };
  const pet = document.querySelector('.dsh-pet-root');
  const chain = [];
  for (let e = pet; e && chain.length < 5; e = e.parentElement) chain.push(D(e));
  return { pet: D(pet), parentChain: chain, body: D(document.body), root: D(document.getElementById('root')) };
})()`);

log('== 页面 ==');
log('  ' + baseline.title + '  ' + baseline.href);
log('  DSH 全局（仅键名）=' + JSON.stringify(baseline.dshGlobals));
log('  __DSH_BOOT_READY__=' + JSON.stringify(baseline.bootReady));
log('  boot entries=' + baseline.boot.entryCount + '  相关=' + JSON.stringify(baseline.boot.relevantEntries));
log('  shell.overlay 里的 dsh-pet root=' + JSON.stringify(hostOverlayFacts.pet));

// ---------------------------------------------------------------------------
// Q3-a：插覆盖层 + 红方块，确认看得见、点击穿透
// ---------------------------------------------------------------------------
const overlay = await cdp.evaluate(`(() => {
  const NS = '__SPG_SPIKE__';
  const state = window[NS] = window[NS] || {};

  // 找一块"真实输入控件"当穿透靶：优先输入框，其次 contenteditable。
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 60 && r.height > 10 && r.bottom > 0 && r.top < innerHeight &&
      s.visibility !== 'hidden' && s.display !== 'none' && s.pointerEvents !== 'none';
  };
  const candidates = [
    ...document.querySelectorAll('textarea'),
    ...document.querySelectorAll('[contenteditable="true"]'),
    ...document.querySelectorAll('input[type="text"]'),
  ].filter(visible);
  const target = candidates[0] || null;
  let cx = Math.round(innerWidth / 2);
  let cy = Math.round(innerHeight * 0.78);
  if (target) {
    const r = target.getBoundingClientRect();
    cx = Math.round(r.left + r.width / 2);
    cy = Math.round(r.top + Math.min(r.height / 2, 24));
  }

  const host = document.createElement('div');
  host.id = 'spg-pet-spike-root';
  host.setAttribute('data-spg-spike', '1');
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;pointer-events:none;';
  const box = document.createElement('div');
  const size = 160;
  box.id = 'spg-pet-spike-box';
  box.style.cssText = 'position:absolute;pointer-events:none;background:rgba(220,20,20,.92);' +
    'border:3px solid #fff;box-shadow:0 0 0 3px rgba(0,0,0,.35);border-radius:12px;' +
    'color:#fff;font:700 15px/1.2 system-ui,sans-serif;display:flex;align-items:center;' +
    'justify-content:center;text-align:center;box-sizing:border-box;';
  box.style.left = Math.max(4, Math.min(innerWidth - size - 4, cx - size / 2)) + 'px';
  box.style.top = Math.max(4, Math.min(innerHeight - size - 4, cy - size / 2)) + 'px';
  box.style.width = box.style.height = size + 'px';
  box.textContent = 'PET SPIKE\\n看得见 · 点得穿';
  box.style.whiteSpace = 'pre-line';
  host.appendChild(box);
  document.body.appendChild(host);

  state.overlayHost = host;
  state.box = box;
  state.target = target;
  state.boxRect = box.getBoundingClientRect();
  state.targetRect = target ? target.getBoundingClientRect() : null;
  state.point = { x: Math.round(state.boxRect.left + state.boxRect.width / 2), y: Math.round(state.boxRect.top + state.boxRect.height / 2) };

  const cs = getComputedStyle(host);
  const b = host.getBoundingClientRect();
  const under = document.elementFromPoint(state.point.x, state.point.y);
  return {
    injected: true,
    overlay: {
      zIndex: cs.zIndex, position: cs.position, pointerEvents: cs.pointerEvents,
      rect: [b.left, b.top, b.width, b.height].map((n) => Math.round(n)),
    },
    boxRect: [state.boxRect.left, state.boxRect.top, state.boxRect.width, state.boxRect.height].map((n) => Math.round(n)),
    clickPoint: state.point,
    target: target ? {
      tag: target.tagName,
      placeholder: target.getAttribute('placeholder') || target.getAttribute('aria-label') || '',
      rect: [state.targetRect.left, state.targetRect.top, state.targetRect.width, state.targetRect.height].map((n) => Math.round(n)),
    } : null,
    elementFromPoint: under ? {
      tag: under.tagName,
      cls: String(under.className || '').slice(0, 80),
      isSpike: !!(under.closest && under.closest('#spg-pet-spike-root')),
    } : null,
    // 用 elementsFromPoint 看绘制顺序（指针穿透的方块不应出现在命中列表里）
    elementsFromPointCount: document.elementsFromPoint(state.point.x, state.point.y).length,
  };
})()`);

log('== Q3 覆盖层 ==');
log('  overlay=' + JSON.stringify(overlay.overlay) + ' box=' + JSON.stringify(overlay.boxRect));
log('  靶=' + JSON.stringify(overlay.target));
log('  方块中心 elementFromPoint=' + JSON.stringify(overlay.elementFromPoint));

// 截图（红方块可见的现场）
const shotPath = SHOT ? resolve(SHOT) : join(tmpdir(), 'spg-pet-spike-' + Date.now() + '.png');
try {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
} catch (err) {
  log('  （截图失败：' + String(err.message || err) + '）');
}

// 真点击：先失焦，点完看谁拿到焦点
await cdp.evaluate(`(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); return true; })()`);
await cdp.mouse(overlay.clickPoint.x, overlay.clickPoint.y);
await sleep(250);
const clickThrough = await cdp.evaluate(`(() => {
  const a = document.activeElement;
  return {
    activeTag: a ? a.tagName : null,
    activePlaceholder: a ? (a.getAttribute('placeholder') || a.getAttribute('aria-label') || '') : '',
    activeEditable: a ? (a.isContentEditable || a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') : false,
    activeInsideSpike: !!(a && a.closest && a.closest('#spg-pet-spike-root')),
    boxStillThere: !!document.getElementById('spg-pet-spike-box'),
  };
})()`);

log('  点击穿透：active=' + JSON.stringify(clickThrough));

// ---------------------------------------------------------------------------
// Q2：右键菜单归谁
// ---------------------------------------------------------------------------
// A. 宿主菜单是不是按目标触发：右键一条会话行，看是否出现角色为 menu 的节点。
const menuBefore = await cdp.evaluate(`(() => ({
  roleMenu: document.querySelectorAll('[role="menu"]').length,
  roleMenuitem: document.querySelectorAll('[role="menuitem"]').length,
  triggers: document.querySelectorAll('[data-context-menu-trigger]').length,
  rows: [...document.querySelectorAll('[role="treeitem"][data-row-key^="session:"]')].length,
}))()`);

const hostRow = await cdp.evaluate(`(() => {
  const rows = [...document.querySelectorAll('[role="treeitem"][data-row-key^="session:"]')];
  const row = rows.find((r) => r.getAttribute('aria-selected') !== 'true') || rows[0];
  if (!row) return null;
  const b = row.getBoundingClientRect();
  return { key: row.getAttribute('data-row-key'), x: Math.round(b.left + b.width / 2), y: Math.round(b.top + Math.min(b.height / 2, 24)) };
})()`);

let hostMenu = { skipped: true };
if (hostRow) {
  await cdp.mouse(hostRow.x, hostRow.y, 'right');
  await sleep(500);
  hostMenu = await cdp.evaluate(`(() => {
    const menus = [...document.querySelectorAll('[role="menu"]')];
    const items = [...document.querySelectorAll('[role="menuitem"]')];
    const m = menus[0];
    const s = m ? getComputedStyle(m) : null;
    const chain = [];
    for (let e = m; e && chain.length < 5; e = e.parentElement) {
      const cs = getComputedStyle(e);
      chain.push({ tag: e.tagName, cls: String(e.className || '').slice(0, 60), position: cs.position, zIndex: cs.zIndex });
    }
    return {
      row: ${JSON.stringify(hostRow.key)},
      roleMenu: menus.length,
      roleMenuitem: items.length,
      sample: menus.slice(0, 3).map((x) => ({
        tag: x.tagName, cls: String(x.className || '').slice(0, 70), role: x.getAttribute('role'),
        text: (x.innerText || '').trim().slice(0, 80),
      })),
      menuStyle: m ? {
        position: s.position, zIndex: s.zIndex, topLayer: !!m.closest('dialog[open]') || (m.matches && m.matches(':popover-open')),
        parentTag: m.parentElement && m.parentElement.tagName,
        chain,
      } : null,
      anyMenuLike: [...document.querySelectorAll('[data-context-menu-content],[data-menu-content],[class*="menu"]')]
        .filter((x) => !x.closest('#spg-pet-spike-root')).slice(0, 8)
        .map((x) => ({ tag: x.tagName, cls: String(x.className || '').slice(0, 70), role: x.getAttribute('role') })),
    };
  })()`);

  // 层叠边界：把红方块临时挪到宿主菜单上，看 z-index:2147483000 能否盖住菜单。
  hostMenu.zOrder = await cdp.evaluate(`(() => {
    const state = window.__SPG_SPIKE__;
    const m = document.querySelector('[role="menu"]');
    if (!m) return { skipped: true };
    const b = m.getBoundingClientRect();
    const oldLeft = state.box.style.left, oldTop = state.box.style.top;
    state.zOld = { left: oldLeft, top: oldTop };
    state.box.style.left = Math.max(0, b.left + b.width / 2 - 80) + 'px';
    state.box.style.top = Math.max(0, b.top + b.height / 2 - 80) + 'px';
    state.box.style.pointerEvents = 'auto';
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    const els = document.elementsFromPoint(cx, cy);
    const boxIdx = els.indexOf(state.box);
    const menuIdx = els.indexOf(m);
    state.box.style.pointerEvents = 'none';
    // 位置留在菜单上，截图证明层叠；截图后由下一步 restore 放回。
    return {
      menuRect: [b.left, b.top, b.width, b.height].map((n) => Math.round(n)),
      boxIdx, menuIdx, boxAboveMenu: boxIdx >= 0 && (menuIdx < 0 || boxIdx < menuIdx),
      hitStack: els.slice(0, 6).map((e) => e.id || String(e.className || e.tagName).slice(0, 50)),
    };
  })()`);
  try {
    const zShot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    hostMenu.zShot = join(tmpdir(), 'spg-pet-spike-zorder-' + Date.now() + '.png');
    writeFileSync(hostMenu.zShot, Buffer.from(zShot.data, 'base64'));
  } catch { /* 截图失败不影响结论 */ }
  await cdp.evaluate(`(() => {
    const s = window.__SPG_SPIKE__;
    if (s && s.zOld) { s.box.style.left = s.zOld.left; s.box.style.top = s.zOld.top; }
    return true;
  })()`);
  await cdp.key('Escape', 'Escape', 27);
  await sleep(250);
  await cdp.key('Escape', 'Escape', 27);
  await sleep(250);
}

// B. 自建 DOM 上的右键：我们 preventDefault + stopPropagation，宿主菜单不该出现。
const ownMenu = await cdp.evaluate(`(() => {
  const NS = '__SPG_SPIKE__';
  const state = window[NS];
  const hit = document.createElement('div');
  hit.id = 'spg-pet-spike-hit';
  hit.style.cssText = 'position:fixed;left:24px;top:180px;width:96px;height:96px;' +
    'z-index:2147483000;pointer-events:auto;background:rgba(30,120,255,.20);' +
    'border:2px dashed rgba(30,120,255,.9);border-radius:10px;';
  document.body.appendChild(hit);
  state.hit = hit;
  state.own = { handlerFired: false, defaultPrevented: false, stopPropagation: true, docCapture: null, docBubble: false, menuBefore: document.querySelectorAll('[role="menu"]').length };

  state.onHitContext = (e) => {
    e.preventDefault();
    e.stopPropagation();
    state.own.handlerFired = true;
    state.own.defaultPrevented = e.defaultPrevented;
    state.own.button = e.button;
    state.own.targetId = e.target && e.target.id;
  };
  state.onDocCapture = (e) => {
    state.own.docCapture = { targetId: e.target && e.target.id, inHit: !!(e.target && e.target.closest && e.target.closest('#spg-pet-spike-hit')) };
  };
  state.onDocBubble = (e) => {
    if (e.target && e.target.id === 'spg-pet-spike-hit') state.own.docBubble = true;
  };
  hit.addEventListener('contextmenu', state.onHitContext);
  document.addEventListener('contextmenu', state.onDocCapture, true);
  document.addEventListener('contextmenu', state.onDocBubble, false);
  const b = hit.getBoundingClientRect();
  state.hitPoint = { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
  return { point: state.hitPoint, rect: [b.left, b.top, b.width, b.height].map((n) => Math.round(n)) };
})()`);

await cdp.mouse(ownMenu.point.x, ownMenu.point.y, 'right');
await sleep(400);
const ownMenuResult = await cdp.evaluate(`(() => {
  const state = window.__SPG_SPIKE__;
  const own = state.own;
  return {
    ...own,
    menuAfter: document.querySelectorAll('[role="menu"]').length,
    hostMenuOpened: document.querySelectorAll('[role="menu"]').length > own.menuBefore,
    ourNodeAlive: !!document.getElementById('spg-pet-spike-hit'),
  };
})()`);

// C. 不挂任何处理器时，宿主有没有全局 contextmenu 拦截（defaultPrevented）。
const globalCtx = await cdp.evaluate(`(() => {
  const d = document.createElement('div');
  d.id = 'spg-pet-spike-plain';
  d.style.cssText = 'position:fixed;left:50%;top:40%;width:60px;height:60px;z-index:2147483000;pointer-events:auto;background:transparent;';
  document.body.appendChild(d);
  const seen = { prevented: null, bubble: false, capture: false };
  const cap = (e) => { seen.capture = true; };
  const bub = (e) => { if (e.target && e.target.id === 'spg-pet-spike-plain') { seen.bubble = true; seen.prevented = e.defaultPrevented; } };
  document.addEventListener('contextmenu', cap, true);
  document.addEventListener('contextmenu', bub, false);
  const b = d.getBoundingClientRect();
  const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: b.left + 30, clientY: b.top + 30, view: window });
  d.dispatchEvent(ev);
  seen.afterDispatch = ev.defaultPrevented;
  document.removeEventListener('contextmenu', cap, true);
  document.removeEventListener('contextmenu', bub, false);
  d.remove();
  return seen;
})()`);

log('== Q2 右键 ==');
log('  宿主基线=' + JSON.stringify(menuBefore));
log('  右键会话行后=' + JSON.stringify({ roleMenu: hostMenu.roleMenu, roleMenuitem: hostMenu.roleMenuitem, sample: hostMenu.sample, menuStyle: hostMenu.menuStyle }));
log('  覆盖层 vs 宿主菜单=' + JSON.stringify(hostMenu.zOrder));
log('  自建菜单=' + JSON.stringify(ownMenuResult));
log('  空白元素全局拦截=' + JSON.stringify(globalCtx));

// 清掉可能残留的宿主菜单
await cdp.key('Escape', 'Escape', 27);
await sleep(150);

// ---------------------------------------------------------------------------
// Q3-b：会话切换 / 面板切换，看自建 DOM 与 shell.overlay 里的宠物是否还在
// ---------------------------------------------------------------------------
const snapState = `(() => {
  const state = window.__SPG_SPIKE__;
  const active = document.querySelector('[role="treeitem"][data-row-key^="session:"][aria-selected="true"]');
  const main = document.querySelector('[data-slot="main"]');
  const root = document.getElementById('root');
  const pet = document.querySelector('.dsh-pet-root');
  return {
    href: location.href,
    timeOrigin: performance.timeOrigin,
    activeSession: active ? active.getAttribute('data-row-key') : null,
    squareConnected: !!(state.box && state.box.isConnected),
    overlayConnected: !!(state.overlayHost && state.overlayHost.isConnected),
    petRootConnected: !!(pet && pet.isConnected),
    petRootSameNode: !!(state.petRoot && pet && state.petRoot === pet),
    mainSameNode: !!(state.main && main && state.main === main),
    rootSameNode: !!(state.root && root && state.root === root),
    roleMenu: document.querySelectorAll('[role="menu"]').length,
  };
})()`;

const beforeSwitch = await cdp.evaluate(`(() => {
  const state = window.__SPG_SPIKE__;
  state.petRoot = document.querySelector('.dsh-pet-root');
  state.main = document.querySelector('[data-slot="main"]');
  state.root = document.getElementById('root');
  const rows = [...document.querySelectorAll('[role="treeitem"][data-row-key^="session:"]')];
  const active = rows.find((r) => r.getAttribute('aria-selected') === 'true');
  const next = rows.find((r) => r !== active && r.getBoundingClientRect().height > 0);
  return {
    active: active ? active.getAttribute('data-row-key') : null,
    next: next ? (() => { const b = next.getBoundingClientRect(); return { key: next.getAttribute('data-row-key'), x: Math.round(b.left + b.width / 2), y: Math.round(b.top + Math.min(b.height / 2, 24)) }; })() : null,
  };
})()`);

let sessionSwitch = { skipped: true };
if (beforeSwitch.next) {
  await cdp.mouse(beforeSwitch.next.x, beforeSwitch.next.y);
  // 等 aria-selected 落到目标行（最多 6 秒）
  for (let i = 0; i < 20; i += 1) {
    await sleep(300);
    const done = await cdp.evaluate(`(() => {
      const r = document.querySelector('[role="treeitem"][data-row-key="${beforeSwitch.next.key}"]');
      return !!(r && r.getAttribute('aria-selected') === 'true');
    })()`);
    if (done) break;
  }
  await sleep(600);
  sessionSwitch = await cdp.evaluate(snapState);
  sessionSwitch.from = beforeSwitch.active;
  sessionSwitch.to = beforeSwitch.next.key;
}

// 面板切换：点侧栏"插件"（root 级全局面板替换 main），再点回会话
const panelButton = await cdp.evaluate(`(() => {
  const b = [...document.querySelectorAll('button[aria-label="插件"]')][0];
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
})()`);

let panelSwitch = { skipped: true };
if (panelButton) {
  await cdp.mouse(panelButton.x, panelButton.y);
  await sleep(900);
  panelSwitch = await cdp.evaluate(snapState);
  // 回会话：点刚才选中的行
  const back = await cdp.evaluate(`(() => {
    const active = document.querySelector('[role="treeitem"][data-row-key^="session:"][aria-selected="true"]') ||
      [...document.querySelectorAll('[role="treeitem"][data-row-key^="session:"]')][0];
    if (!active) return null;
    const b = active.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + Math.min(b.height / 2, 24)) };
  })()`);
  if (back) {
    await cdp.mouse(back.x, back.y);
    await sleep(700);
  } else {
    await cdp.key('Escape', 'Escape', 27);
  }
  panelSwitch.backToSession = await cdp.evaluate(snapState);
}

log('== Q3 SPA ==');
log('  会话切换=' + JSON.stringify(sessionSwitch));
log('  面板切换=' + JSON.stringify(panelSwitch));

// ---------------------------------------------------------------------------
// Q3-c：Shadow DOM 样式隔离能否用
// ---------------------------------------------------------------------------
const shadow = await cdp.evaluate(`(() => {
  const out = { supported: typeof Element.prototype.attachShadow === 'function' };
  if (!out.supported) return out;
  const light = document.createElement('div');
  light.id = 'spg-pet-spike-light';
  light.className = 'spg-shadow-test';
  light.textContent = 'light';
  light.style.cssText = 'position:fixed;left:140px;top:320px;z-index:2147483000;pointer-events:none;';
  const host = document.createElement('div');
  host.id = 'spg-pet-spike-shadow';
  host.style.cssText = 'position:fixed;left:140px;top:360px;width:100px;height:60px;z-index:2147483000;pointer-events:none;';
  const sr = host.attachShadow({ mode: 'open' });
  sr.innerHTML = '<style>:host{all:initial;display:block}.spg-shadow-test{position:fixed;left:140px;top:360px;width:100px;height:60px;background:rgb(0,128,255);color:rgb(0,0,0);font:12px system-ui}</style><div class="spg-shadow-test">shadow</div>';
  const style = document.createElement('style');
  style.id = 'spg-pet-spike-light-style';
  style.textContent = '.spg-shadow-test{color:rgb(255,0,0)}';
  document.head.appendChild(style);
  document.body.append(light, host);
  const lightColor = getComputedStyle(light).color;
  const shadowDiv = sr.querySelector('.spg-shadow-test');
  const shadowColor = getComputedStyle(shadowDiv).color;
  const b = shadowDiv.getBoundingClientRect();
  out.lightColor = lightColor;
  out.shadowColor = shadowColor;
  out.shadowRect = [b.left, b.top, b.width, b.height].map((n) => Math.round(n));
  out.shadowRootAvailable = !!shadowDiv.getRootNode().host;
  out.isolated = lightColor !== shadowColor;
  return out;
})()`);

log('== Q3 Shadow DOM ==');
log('  supported=' + shadow.supported + ' light=' + shadow.lightColor + ' shadow=' + shadow.shadowColor +
    ' isolated=' + shadow.isolated + ' rect=' + JSON.stringify(shadow.shadowRect));

// ---------------------------------------------------------------------------
// 清理：删掉所有探针节点、监听器、全局名；不留垃圾
// ---------------------------------------------------------------------------
const cleanup = await cdp.evaluate(`(() => {
  const NS = '__SPG_SPIKE__';
  const state = window[NS] || {};
  try {
    if (state.hit && state.onHitContext) state.hit.removeEventListener('contextmenu', state.onHitContext);
    if (state.onDocCapture) document.removeEventListener('contextmenu', state.onDocCapture, true);
    if (state.onDocBubble) document.removeEventListener('contextmenu', state.onDocBubble, false);
    if (state.overlayHost) state.overlayHost.remove();
    if (state.hit) state.hit.remove();
    document.getElementById('spg-pet-spike-shadow')?.remove();
    document.getElementById('spg-pet-spike-light')?.remove();
    document.getElementById('spg-pet-spike-light-style')?.remove();
    document.querySelectorAll('#spg-pet-spike-plain').forEach((e) => e.remove());
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    delete window[NS];
    return {
      overlayGone: !document.getElementById('spg-pet-spike-root'),
      boxGone: !document.getElementById('spg-pet-spike-box'),
      hitGone: !document.getElementById('spg-pet-spike-hit'),
      shadowGone: !document.getElementById('spg-pet-spike-shadow'),
      lightGone: !document.getElementById('spg-pet-spike-light'),
      plainGone: !document.getElementById('spg-pet-spike-plain'),
      namespaceGone: !(NS in window),
      bodyChildren: document.body.children.length,
      roleMenu: document.querySelectorAll('[role="menu"]').length,
    };
  } catch (err) {
    return { error: String(err && err.message || err) };
  }
})()`);

log('== 清理 ==');
log('  ' + JSON.stringify(cleanup));
log('  截图=' + shotPath);

const result = {
  ok: true,
  url: URL_.replace(/([?&]token=)[^&]+/, '$1***'),
  chromium: ATTACH ? { mode: 'attach', port: DEBUG_PORT } : { mode: 'headless' },
  page: baseline,
  hostOverlay: hostOverlayFacts,
  q1: {
    windowGlobals: baseline.dshGlobals,
    boot: baseline.boot,
    moduleLoader: baseline.moduleLoader,
  },
  q2: {
    baseline: menuBefore,
    hostMenu,
    ownMenu: ownMenuResult,
    globalContextMenu: globalCtx,
  },
  q3: {
    overlay,
    clickThrough,
    sessionSwitch,
    panelSwitch,
    shadow,
  },
  cleanup,
  shot: shotPath,
  console: cdp.console.slice(-12),
};

if (JSON_OUT) console.log(JSON.stringify(result, null, 2));

// 先杀 Chrome，等句柄释放后删临时 profile，再退出；
// 不主动 ws.close()，避免 Windows 上 libuv 的关闭断言。
await disposeAndWait();
process.exit(0);
