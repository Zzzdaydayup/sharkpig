// =====================================================================
// 客户端自检台（85-debug.js）
//
// 为什么存在：2026-11-28 查"喂食后食物看不见"，三轮都卡在
//   "浏览器里跑的是哪一版客户端 / 叠层到底走到哪一步 / 被谁盖住"，
// 每次都要让用户开 F12 贴日志。这份心跳把这些事实直接送给宿主，
// 用 `scripts/debug.ps1`（或 GET /sharkpig-games/debug/console?format=text）一条命令看完。
//
// 约束：
//   · 只读取，不改业务；任何异常吞掉，绝不影响面板。
//   · 环形缓冲 100 条事件，心跳每 5 秒一次，只送增量。
//   · 手查：控制台里 `__spgDbg.events` / `__spgDbg.caps`。
// =====================================================================
const SPG_DBG = {
  bootAt: Date.now(),
  caps: CLIENT_CAPS,
  events: [],
  poll: { ok: 0, err: 0, lastAt: 0, lastMs: 0 },
  sentAt: 0,
  lastReportAt: 0,
};

/** 记一条事件（环形缓冲 100）。detail 只放能 JSON 化的小对象。 */
function dbgEvent(kind, detail) {
  try {
    SPG_DBG.events.push({ at: Date.now(), kind: String(kind), detail: detail === undefined ? null : detail });
    if (SPG_DBG.events.length > 100) SPG_DBG.events.splice(0, SPG_DBG.events.length - 100);
  } catch { /* ignore */ }
}

/** 心跳：把新增事件 + 连接健康报给宿主。失败静默（断网时不该再刷屏）。 */
function dbgReport() {
  const now = Date.now();
  const fresh = SPG_DBG.events.filter((e) => e.at > SPG_DBG.sentAt);
  SPG_DBG.sentAt = now;
  SPG_DBG.lastReportAt = now;
  const body = {
    caps: SPG_DBG.caps,
    at: now,
    ageSec: Math.round((now - SPG_DBG.bootAt) / 1000),
    href: (() => { try { return String(location.href).slice(0, 160); } catch { return ''; } })(),
    ua: (() => { try { return String(navigator.userAgent).slice(0, 160); } catch { return ''; } })(),
    poll: SPG_DBG.poll,
    events: fresh.slice(-50),
  };
  try {
    fetch(API + '/debug/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

/** 探一次 /state：证明浏览器到宿主这条路还活着，顺带量个延迟。 */
function dbgPing() {
  const t0 = Date.now();
  try {
    fetch(API + '/state', { cache: 'no-store' })
      .then((r) => r.json())
      .then(() => { SPG_DBG.poll.ok += 1; SPG_DBG.poll.lastAt = Date.now(); SPG_DBG.poll.lastMs = Date.now() - t0; })
      .catch(() => { SPG_DBG.poll.err += 1; SPG_DBG.poll.lastAt = Date.now(); });
  } catch {
    SPG_DBG.poll.err += 1;
  }
}

function installDebug() {
  try {
    // 默认**不上报**：诊断是工具的事，不该让产品常驻发心跳。
    // 只有地址带 ?spgdebug=1（或 localStorage.spgDebug='1'）才开——scripts/inspect.mjs 会自动带上。
    // 但 window.__spgDbg 始终挂着，控制台/CDP 随时能读事件环，不需要开开关。
    window.__spgDbg = SPG_DBG;
    let beacon = false;
    try {
      const q = new URLSearchParams(location.search);
      beacon = q.get('spgdebug') === '1' || (() => { try { return localStorage.getItem('spgDebug') === '1'; } catch { return false; } })();
    } catch { beacon = false; }
    SPG_DBG.beacon = beacon;
    window.addEventListener('error', (e) => dbgEvent('js-error', { msg: String((e && e.message) || '').slice(0, 200) }));
    window.addEventListener('unhandledrejection', (e) => {
      const r = e && e.reason;
      dbgEvent('js-rejection', { msg: String((r && r.message) || r || '').slice(0, 200) });
    });
    dbgEvent('boot', { caps: SPG_DBG.caps, beacon });
    if (!beacon) return;
    dbgReport();
    setInterval(() => { dbgPing(); dbgReport(); }, 5000);
  } catch { /* ignore */ }
}
