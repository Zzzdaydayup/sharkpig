/**
 * 假宠物（dsh-pet 的公开 HTTP 面）
 *
 * 独立运行时用它顶替真的 dsh-pet：插件对宠物只做 HTTP，所以把那一面实现出来，
 * 宿主半边就能完整跑起来——不发一条假数据，走的还是线上那套协议。
 *
 * 实现范围（与 lib/pet.js + lib/index.js 实际调用严格对齐）：
 *   GET  /dsh-pet-7340/config                  → 发现实例（插件按 key 含「鲨猪」挑一只能用的）
 *   GET  /dsh-pet-7340/state                   → 菜单/气泡快照（插件用它做菜单自愈）
 *   POST /dsh-pet-7340/anim                    → 播片段（{name} 或 {url}）
 *   POST /dsh-pet-7340/broadcast               → 说话
 *   POST /dsh-pet-7340/lock [+ /lock/release]  → 抢/放站岗锁
 *   POST /dsh-pet-7340/menu/item               → 注册菜单项
 *   GET  /dsh-pet-7340/menu/events?wait=       → 长轮询点击事件（我们在这里注入"用户点击"）
 *   GET  /dsh-pet-7340/thumb/:pet/:name.webm   → 真素材（从角色包读）
 *   POST /dsh-pet-7340/playback/:id/report      → 渲染端上报（真宠物由浏览器发；这里由假宠物自己模拟）
 *   GET  /dsh-pet-7340/playback/:id?wait=ended  → 播放回执（长轮询；到时长自动 ended）
 *
 * 额外给开发页用的私有接口（真宠物没有，真实运行也不会调到）：
 *   GET  /dsh-pet-7340/_now      → 当前在播的片段 / 最后一句台词
 *   POST /dsh-pet-7340/_click    → 模拟用户点菜单
 *   GET  /dsh-pet-7340/_events   → 最近调用流水（便于确认插件到底发了什么）
 */
import { readFile } from 'node:fs/promises';
import { CLIP_MS } from '../core/clip-catalog.js';
import { join } from 'node:path';

const ROUTE = '/dsh-pet-7340';
const OWNER = '🐷 鲨猪';

export function createPetStub({ packDir, log = () => {} } = {}) {
  /** @type {{items: {owner:string,label:string}[], anim: {name:string,at:number}|null, say: {text:string,duration:number,at:number}|null, waiters: Function[]}} */
  // currentClip 初值是待机：真宠物永远有在播的片段，不会返回空。
  // 空的语义是「未知」，姿态引擎会当成「别人的动作」并等满预算，测试里就会白等 12 秒。
  const s = { items: [], anim: null, currentClip: '待机', say: null, lockId: null, waiters: [], events: [], workState: 'idle', counter: 0, playbacks: new Map() };

  const push = (kind, detail) => {
    s.events.push({ at: Date.now(), kind, detail });
    if (s.events.length > 200) s.events.shift();
    log(`[pet] ${kind} ${detail ?? ''}`);
  };

  const json = (res, code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
    return true;
  };

  function takeName(payload) {
    if (payload && typeof payload.name === 'string' && payload.name) return payload.name;
    if (payload && typeof payload.url === 'string' && payload.url) {
      // .../thumb/鲨猪/<name>.webm?v=13 → <name>
      try {
        const u = new URL(payload.url);
        const seg = u.pathname.split('/').pop() || '';
        return decodeURIComponent(seg.replace(/\.webm$/i, '')) || payload.url;
      } catch {
        return payload.url;
      }
    }
    return '';
  }

  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith(ROUTE)) return false;
    const rest = url.pathname.slice(ROUTE.length) || '/';

    // ── 素材：真 webm，从角色包读 ──────────────────────────────
    if (rest.startsWith('/thumb/') && req.method === 'GET') {
      const parts = rest.split('/').filter(Boolean); // ['thumb', pet, file]
      const petName = decodeURIComponent(parts[1] || '');
      const file = decodeURIComponent((parts[2] || '').replace(/\.webm$/i, '')) + '.webm';
      for (const dir of [`${petName}-animation`, `${petName}-memes`, 'main-animation']) {
        try {
          const buf = await readFile(join(packDir, dir, file));
          res.writeHead(200, { 'content-type': 'video/webm', 'cache-control': 'no-cache' });
          return res.end(buf);
        } catch { /* 换下一个目录 */ }
      }
      push('thumb-miss', file);
      return json(res, 404, { ok: false, reason: 'no-asset', file, packDir }), true;
    }

    if (rest === '/config' && req.method === 'GET') {
      return json(res, 200, {
        main: { pets: [{ id: 'main', name: '蓝毛小女仆', display: 'none' }] },
        鲨猪: { pets: [{ id: 'sharkpig1', name: '鲨猪', display: 'web' }] },
      }), true;
    }

    if (rest === '/state' && req.method === 'GET') {
      return json(res, 200, {
        ok: true,
        // 真宠物是长轮询：counter 变化即唤醒 /state?since=…。这里也要给，
        // 否则编排器的观察层会判定"宿主不支持长轮询"并退回每秒轮询，端到端就测不到事件驱动。
        counter: s.counter,
        sections: {
          menu: { counter: Date.now(), data: { items: s.items } },
          // 工作状态：真宠物由 DSH 会话事件驱动；这里给个可切换的开关，供测试与开发页用
          workStatus: { counter: Date.now(), data: { state: s.workState, task: null, sessionId: '' } },
        },
        pets: { sharkpig1: { say: s.say ? { text: s.say.text } : null, anim: { counter: 0, data: { name: s.currentClip } } } },
      }), true;
    }

    // 播放回执：真宠物由渲染端上报；假宠物在这里按素材时长自己"演完"。
    // 编排器靠它校准时长、发现卡死，所以独立宿主也必须实现，事件路径才有端到端覆盖。
    if (rest.startsWith('/playback/') && req.method === 'POST') {
      const id = decodeURIComponent(rest.slice('/playback/'.length).replace(/\/report$/, ''));
      const rec = s.playbacks.get(id);
      const body = await readBody(req);
      if (!rec) return json(res, 200, { ok: false, reason: 'unknown-playback' }), true;
      if (body && typeof body.status === 'string') rec.status = body.status;
      s.counter += 1;
      return json(res, 200, { ok: true }), true;
    }

    if (rest.startsWith('/playback/') && req.method === 'GET') {
      const id = decodeURIComponent(rest.slice('/playback/'.length));
      const rec = s.playbacks.get(id);
      if (!rec) return json(res, 200, { ok: false, reason: 'unknown-playback' }), true;
      const url = new URL(req.url, 'http://x');
      const timeout = Math.max(0, Math.min(10000, Number(url.searchParams.get('timeout')) || 0));
      const due = Math.max(0, rec.endsAt - Date.now());
      if (rec.status === 'ended' || due <= 0) {
        rec.status = 'ended';
        return json(res, 200, { ...rec, matched: true }), true;
      }
      const wait = Math.min(due, timeout || due);
      await new Promise((r) => setTimeout(r, wait));
      const ended = Date.now() >= rec.endsAt;
      if (ended) rec.status = 'ended';
      return json(res, 200, { ...rec, matched: ended }), true;
    }

    if (rest === '/anim' && req.method === 'POST') {
      const payload = await readBody(req);
      const name = takeName(payload);
      s.anim = { name, at: Date.now() };
      if (name) s.currentClip = name;
      push('anim', name);
      const pb = 'pb-' + (s.counter + 1);
      const ms = Number(CLIP_MS[name]) || 3000;
      // 上一段被顶掉：真宠物会把它标成 cancelled（回执语义要对齐）
      for (const [oldId, oldRec] of s.playbacks) {
        if (oldRec.status === 'playing') { oldRec.status = 'cancelled'; s.playbacks.set(oldId, oldRec); }
      }
      s.playbacks.set(pb, { playbackId: pb, status: 'playing', clip: name || '', startedAt: Date.now(), endsAt: Date.now() + ms, matched: false });
      s.counter += 1;
      return json(res, 200, { ok: true, name, playbackId: pb }), true;
    }

    // 位置：放桌上（place）会把小猪一路挪到食物旁边，这里必须真的应答，
    // 否则 /position 404 会让投喂走 preempted 分支（食物被扣、却没有吃——正是用户报的那个 bug）
    if (rest === '/position' && req.method === 'POST') {
      const payload = await readBody(req);
      const x = Number(payload?.x);
      const y = Number(payload?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        return json(res, 400, { ok: false, reason: 'bad-position' }), true;
      }
      s.position = { x, y, at: Date.now() };
      push('position', `${x.toFixed(2)},${y.toFixed(2)}`);
      return json(res, 200, { ok: true, x, y }), true;
    }

    if (rest === '/broadcast' && req.method === 'POST') {
      const payload = await readBody(req);
      s.say = { text: String(payload?.text ?? ''), duration: Number(payload?.duration) || 4000, at: Date.now() };
      push('say', `「${s.say.text}」`);
      return json(res, 200, { ok: true }), true;
    }

    if (rest === '/lock' && req.method === 'POST') {
      const payload = await readBody(req);
      const asked = String(payload?.lockId ?? '');
      if (s.lockId && asked !== s.lockId) {
        return json(res, 200, { ok: false, reason: 'locked' }), true;
      }
      if (!s.lockId) s.lockId = 'lk-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
      push('lock', s.lockId);
      return json(res, 200, { ok: true, lockId: s.lockId }), true;
    }

    if (rest === '/lock/release' && req.method === 'POST') {
      const payload = await readBody(req);
      if (payload?.force || String(payload?.lockId ?? '') === s.lockId || !payload) {
        s.lockId = null;
        push('unlock', payload?.force ? 'force' : 'ok');
        return json(res, 200, { ok: true }), true;
      }
      return json(res, 200, { ok: false, reason: 'lock-lost' }), true;
    }

    if (rest === '/menu/item') {
      if (req.method === 'POST') {
        const payload = await readBody(req);
        const labels = Array.isArray(payload?.labels) ? payload.labels.map(String) : [];
        s.items = labels.map((label) => ({ owner: String(payload?.owner ?? OWNER), label, action: 'third-party' }));
        push('menu', labels.join(' | '));
        return json(res, 200, { ok: true, items: s.items }), true;
      }
      return json(res, 200, { ok: true, items: s.items }), true;
    }

    // 长轮询：有人注入点击就立刻返回；否则按 wait 超时返回空
    if (rest === '/menu/events' && req.method === 'GET') {
      const wait = Math.min(Number(url.searchParams.get('wait')) || 0, 25_000);
      const owner = url.searchParams.get('owner') || '';
      const item = await takeClick(owner, wait);
      return json(res, 200, { ok: true, items: item ? [item] : [] }), true;
    }

    if (rest === '/_now' && req.method === 'GET') {
      return json(res, 200, { ok: true, anim: s.anim, say: s.say, items: s.items, lockId: s.lockId }), true;
    }

    if (rest === '/_work' && req.method === 'POST') {
      const payload = await readBody(req);
      s.workState = String(payload?.state || 'idle') === 'working' ? 'working' : 'idle';
      // 真宠物在工作时会播 工作状态-*；假宠物也要一致，否则编排器的"只让位给看得见的工作"
      // 契约在测试里会被误判成幽灵（2026-12-03 的契约）。
      s.currentClip = s.workState === 'working' ? '工作状态-打字' : '待机';
      push('work', s.workState + ' clip=' + s.currentClip);
      return json(res, 200, { ok: true, state: s.workState }), true;
    }

    if (rest === '/_events' && req.method === 'GET') {
      return json(res, 200, { ok: true, events: s.events.slice(-80) }), true;
    }

    if (rest === '/_click' && req.method === 'POST') {
      const payload = await readBody(req);
      const label = String(payload?.label ?? '');
      const item = { owner: String(payload?.owner ?? OWNER), label, action: 'third-party' };
      const w = s.waiters.shift();
      if (w) w(item);
      else s.pendingClicks = (s.pendingClicks || 0) + 1;
      push('click', label);
      return json(res, 200, { ok: true, delivered: !!w }), true;
    }

    return json(res, 404, { ok: false, reason: 'pet-route-not-found', rest }), true;
  }

  function takeClick(owner, wait) {
    if (s.pendingClicks > 0) {
      s.pendingClicks -= 1;
      return Promise.resolve({ owner, label: s.items[0]?.label ?? '' });
    }
    return new Promise((resolve) => {
      const done = (item) => {
        clearTimeout(t);
        resolve(item);
      };
      const t = setTimeout(() => {
        s.waiters = s.waiters.filter((x) => x !== done);
        resolve(null);
      }, wait || 1);
      s.waiters.push(done);
    });
  }

  return { handle, state: s, ROUTE };
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}
