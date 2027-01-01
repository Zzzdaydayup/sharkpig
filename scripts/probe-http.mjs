#!/usr/bin/env node
/**
 * probe-http.mjs —— 路由/静态资源契约探针（纯 HTTP，不碰插件代码）
 *
 * 为什么需要：历史上真实发生过「/pic 路由搬家后相对路径少退一层 → 12 张食物图全 404」，
 * 而 deploy 只验 /state 健康，所以一路绿灯到用户手里才炸。后来又发生过一次同构事故：
 * 路由从 lib/index.js 搬到 adapters/dsh/ 时漏了三个 node: 内置函数的 import，
 * /backup/restore 一调用就 ReferenceError（被兜底 catch 压成 500）—— 备份兜底路径整个失效。
 *
 * 所以这个探针的重点不是"探几个"，而是**覆盖率可自证**：
 *   入口清单不写死，从 adapters/dsh/routes.js 里正则扫出来，与本文件的探针表逐个对账。
 *   扫得到、但没登记的入口 → 直接判红（"加了路由忘了加探针"不会再静默发生）。
 *
 * 三种模式（每个入口必须显式归类，不存在"顺手就算探过了"）：
 *   probe —— 真的打一下并断言状态。副作用已逐个确认：无 / 幂等 / 只动内存
 *   guard —— 只验开发接口守卫还在：不带 x-dsh-games-dev 必须 403（不触发副作用）
 *   skip  —— 有真实副作用（开一轮 / 扣饭票 / 打回相位 / 驱动宠物动画），探针不碰，由 run.ps1 覆盖
 *
 * 用法：
 *   node scripts/probe-http.mjs            # 全量
 *   node scripts/probe-http.mjs --json     # 机器可读
 *   node scripts/probe-http.mjs --base http://127.0.0.1:3080
 *
 * 退出码：0 全过；1 有失败。
 */
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const BASE = (() => {
  const i = args.indexOf('--base');
  return i >= 0 ? args[i + 1] : 'http://127.0.0.1:3080';
})();
const JSON_OUT = args.includes('--json');

const P = '/sharkpig-games';
const DEV = { 'x-dsh-games-dev': '1' };
const rows = [];

async function hit(path, { method = 'GET', body, header } = {}) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(header || {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const ct = r.headers.get('content-type') || '';
    const buf = Buffer.from(await r.arrayBuffer());
    let json = null;
    try { json = JSON.parse(buf.toString('utf8')); } catch { /* 不是 JSON（图片/文本） */ }
    return { status: r.status, ct, buf, ms: Date.now() - t0, json };
  } catch (err) {
    return { error: String((err && err.message) || err), ms: Date.now() - t0 };
  }
}

const good = (detail) => ({ ok: true, detail });
const bad = (detail) => ({ ok: false, detail });

/**
 * 探针表。route 必须与 adapters/dsh/routes.js 里的 `rest === '<route>'` 逐字一致。
 * 新增路由时必须在这里给它一个分类，否则下面的自证会判红。
 */
const entries = [
  // ─────────────────────────────── 实探：只读 ───────────────────────────────
  {
    route: '/runtime', label: 'GET /runtime（关闭=disabled / 打开=snapshot）', mode: 'probe',
    async run() {
      const r = await hit(P + '/runtime');
      const okShape = r.json && r.json.ok === true
        && (r.json.enabled === false || (r.json.enabled === true && r.json.intent && r.json.pose));
      return r.status === 200 && okShape
        ? good(r.status + ' enabled=' + r.json.enabled)
        : bad(r.status + ' ' + JSON.stringify(r.json));
    },
  },
  {
    route: '/runtime/input', label: 'POST /runtime/input（空 body 应 400）', mode: 'probe',
    async run() {
      const r = await hit(P + '/runtime/input', { method: 'POST', body: {} });
      return r.status === 400 && r.json && r.json.reason === 'bad-input'
        ? good(r.status + ' ' + r.ms + 'ms')
        : bad(r.status + ' ' + JSON.stringify(r.json));
    },
  },
  {
    route: '/state', label: 'GET /state', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/state');
      if (r.error) return bad(r.error);
      const need = ['phase', 'canteen', 'inventory', 'settings', 'catalog', 'debug', 'feedFx'];
      const miss = r.json ? need.filter((k) => !(k in r.json)) : need;
      return r.status === 200 && !miss.length
        ? good(r.status + ' ' + r.ms + 'ms')
        : bad(r.status + ' 缺字段=' + (miss.join(',') || '无'));
    },
  },
  {
    route: '/debug/console', label: 'GET /debug/console (+text)', mode: 'probe',
    run: async () => {
      const a = await hit(P + '/debug/console');
      if (a.error) return bad(a.error);
      const b = await hit(P + '/debug/console?format=text');
      if (b.error) return bad(b.error);
      return a.status === 200 && b.status === 200
        ? good(a.status + '/' + b.status + ' ' + a.ms + 'ms')
        : bad('json=' + a.status + ' text=' + b.status);
    },
  },
  {
    route: '/backup/list', label: 'GET /backup/list', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/backup/list');
      if (r.error) return bad(r.error);
      const okShape = r.json && Array.isArray(r.json.list);
      return r.status === 200 && okShape
        ? good(r.status + ' ' + r.json.list.length + ' 份')
        : bad(r.status + ' list=' + JSON.stringify(r.json && r.json.list));
    },
  },

  // ─────────────────────────── 实探：只动内存 / 幂等 ───────────────────────────
  {
    route: '/debug/report', label: 'POST /debug/report', mode: 'probe',
    run: async () => {
      // 带明显标记：这条会覆盖服务端内存里的客户端心跳视图，标记过之后 /debug/console 里一眼能看出是探针写的
      const r = await hit(P + '/debug/report', {
        method: 'POST',
        body: { href: 'probe-http', ua: 'probe-http', caps: ['probe'], events: [] },
      });
      return !r.error && r.status === 200 && r.json && r.json.ok === true
        ? good(r.status + ' ' + r.ms + 'ms')
        : bad(r.error || r.status + ' ' + JSON.stringify(r.json));
    },
  },
  {
    route: '/pos', label: 'POST /pos（空坐标=不更新）', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/pos', { method: 'POST', body: {} });
      return !r.error && r.status === 200
        ? good(r.status + ' ' + r.ms + 'ms')
        : bad(r.error || String(r.status));
    },
  },
  {
    route: '/menu/action', label: 'POST /menu/action（坏 label 应 400）', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/menu/action', { method: 'POST', body: { label: '__spg_probe__' } });
      if (r.error) return bad(r.error);
      return r.status === 400 && r.json && r.json.reason === 'bad-label'
        ? good('400 bad-label')
        : bad(r.status + ' ' + JSON.stringify(r.json));
    },
  },
  {
    route: '/exchange', label: 'POST /exchange（未知材料）', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/exchange', { method: 'POST', body: { key: '__spg_probe__' } });
      if (r.error) return bad(r.error);
      return r.status === 200 && r.json && r.json.ok === false && r.json.reason === 'unknown-item'
        ? good('200 unknown-item')
        : bad(r.status + ' ' + JSON.stringify(r.json && r.json.reason));
    },
  },
  // WP4 委托：这两条是纯错误分支，不写状态（领未知 id / 空讲解）
  {
    route: '/quests/claim', label: 'POST /quests/claim（未知 id 应 quest-unknown）', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/quests/claim', { method: 'POST', body: { id: '__spg_probe__' } });
      if (r.error) return bad(r.error);
      return r.status === 200 && r.json && r.json.ok === false && r.json.reason === 'quest-unknown'
        ? good('200 quest-unknown')
        : bad(r.status + ' ' + JSON.stringify(r.json && r.json.reason));
    },
  },
  {
    route: '/quests/teach', label: 'POST /quests/teach（空文本应 text-empty）', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/quests/teach', { method: 'POST', body: { text: '   ' } });
      if (r.error) return bad(r.error);
      return r.status === 200 && r.json && r.json.ok === false && r.json.reason === 'text-empty'
        ? good('200 text-empty')
        : bad(r.status + ' ' + JSON.stringify(r.json && r.json.reason));
    },
  },
  // WP11 日记：两条都是纯错误分支（不写状态、不调模型、不落盘），所以可以实探。
  // 顺带证明「今天没过完不许写」和「坏日期不许写」这两道闸真的在。
  {
    route: '/diary/compose', label: 'POST /diary/compose（坏日期 / 未来日）', mode: 'probe',
    run: async () => {
      const badDay = await hit(P + '/diary/compose', { method: 'POST', body: { day: '2026-02-30' } });
      if (badDay.error) return bad(badDay.error);
      if (badDay.status !== 200 || !badDay.json || badDay.json.ok !== false || badDay.json.reason !== 'bad-day') {
        return bad('bad-day 分支没通：' + badDay.status + ' ' + JSON.stringify(badDay.json && badDay.json.reason));
      }
      const future = await hit(P + '/diary/compose', { method: 'POST', body: { day: '2999-12-31' } });
      if (future.error) return bad(future.error);
      if (future.status !== 200 || !future.json || future.json.ok !== false || future.json.reason !== 'future-day') {
        return bad('future-day 分支没通：' + future.status + ' ' + JSON.stringify(future.json && future.json.reason));
      }
      return good('200 bad-day / future-day（都不落盘）');
    },
  },
  {
    route: '/skip', label: 'POST /skip（非 break 相位=no-op）', mode: 'probe',
    run: async () => {
      // 只有在"不是休息中"时才是纯 no-op；休息中点它会真的提前结束休息 → 运行时跳过，别动用户的相位
      const s = await hit(P + '/state');
      const phase = s.json && s.json.phase;
      if (phase === 'break') return { skip: true, detail: '相位=break，跳过以免提前结束休息' };
      const r = await hit(P + '/skip', { method: 'POST' });
      if (r.error) return bad(r.error);
      if (r.status !== 200) return bad(String(r.status));
      return good('200 phase=' + (r.json && r.json.phase) + ' ok=' + (r.json && r.json.ok));
    },
  },
  {
    route: '/settings', label: 'POST /settings（非法值应整份拒绝）', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/settings', { method: 'POST', body: { focusSec: 999999 } });
      if (r.error) return bad(r.error);
      return r.status === 200 && r.json && r.json.ok === false && r.json.reason === 'bad-settings'
        ? good('200 bad-settings')
        : bad(r.status + ' ' + JSON.stringify(r.json && r.json.reason));
    },
  },
  {
    route: '/pause', label: 'POST /pause（非 focus 相位=no-op）', mode: 'probe',
    run: async () => {
      const s = await hit(P + '/state');
      if (s.json && s.json.phase === 'focus') return { skip: true, detail: '正在专注，跳过以免暂停你的计时' };
      const r = await hit(P + '/pause', { method: 'POST' });
      if (r.error) return bad(r.error);
      if (r.status !== 200) return bad(String(r.status));
      return good('200 phase=' + (r.json && r.json.phase) + (r.json && r.json.reason ? ' reason=' + r.json.reason : ''));
    },
  },
  {
    route: '/resume', label: 'POST /resume（非 paused 相位=no-op）', mode: 'probe',
    run: async () => {
      const s = await hit(P + '/state');
      if (s.json && s.json.phase === 'paused') return { skip: true, detail: '后台是暂停态，跳过以免替你继续计时' };
      const r = await hit(P + '/resume', { method: 'POST' });
      if (r.error) return bad(r.error);
      if (r.status !== 200) return bad(String(r.status));
      return good('200 phase=' + (r.json && r.json.phase) + (r.json && r.json.reason ? ' reason=' + r.json.reason : ''));
    },
  },
  {
    route: '/feed', label: 'POST /feed (dryRun 不扣库存)', mode: 'probe',
    run: async () => {
      const r = await hit(P + '/feed', { method: 'POST', body: { key: 'snack.corn', dryRun: true }, header: DEV });
      if (r.error) return bad(r.error);
      if (r.status !== 200) return bad(r.status + ' ' + JSON.stringify(r.json && r.json.reason));
      // 出门时在 dryRun 之前拒绝直接投喂，拒绝原因必须与同一响应里的旅行状态一致。
      if (r.json?.secondLife?.status === 'away' || r.json?.travel?.trip?.status === 'away') {
        return r.json.ok === false && r.json.reason === 'away' && !r.json.applied
          ? good('200 away（旅行中拒绝直接投喂）')
          : bad('旅行中应拒绝投喂并返回 away');
      }
      if (r.json && r.json.ok === true && r.json.applied) {
        return good(r.status + ' applied=' + JSON.stringify(r.json.applied));
      }
      // 库存里没有这个食材时走的是 out-of-stock：路由本身是通的，只是这次没东西可试算
      if (r.json && r.json.reason === 'out-of-stock') return good('200 out-of-stock（路由通，无库存可试算）');
      return bad(r.status + ' ' + JSON.stringify(r.json && r.json.reason));
    },
  },
  {
    route: '/bento', label: 'POST /bento（无效请求不寄便当）', mode: 'probe',
    run: async () => {
      // JSON null 在解析时就必须被拒绝，不占用每趟旅行唯一的寄送机会。
      const r = await hit(P + '/bento', { method: 'POST', body: null });
      return r.status === 400 && r.json?.ok === false && r.json.reason === 'bad-request'
        ? good('400 bad-request') : bad(r.error || r.status + ' ' + r.json?.reason);
    },
  },
  // ★ 这条就是"缺 import 就 500"的回归网：正确实现必须 404 not-found，而不是 500。
  //   用不存在的备份名 → 代码在 existsSync 处就返回，不会写任何文件（已验证）。
  {
    route: '/backup/restore', label: 'POST /backup/restore（坏名字应 404）', mode: 'probe',
    run: async () => {
      const name = 'spg-probe-' + Date.now() + '-' + Math.random().toString(16).slice(2) + '.json';
      const r = await hit(P + '/backup/restore', { method: 'POST', body: { name }, header: DEV });
      if (r.error) return bad(r.error);
      if (r.status === 500) return bad('500 —— 路由抛异常（历史事故：少了 node:fs/node:path 的 import）');
      return r.status === 404 && r.json && r.json.reason === 'not-found'
        ? good('404 not-found')
        : bad(r.status + ' ' + JSON.stringify(r.json));
    },
  },

  // ─────────────────────── 实探：开发纯函数探针（带 dev 头） ───────────────────────
  ...['/mood/eval', '/mutter/eval', '/meal/eval', '/selftest', '/selftest/run'].map((route) => ({
    route, label: 'POST ' + route + '（纯函数/内存）', mode: 'probe',
    run: async () => {
      const r = await hit(P + route, { method: 'POST', body: {}, header: DEV });
      if (r.error) return bad(r.error);
      return r.status === 200 ? good(r.status + ' ' + r.ms + 'ms') : bad(r.status + ' ' + JSON.stringify(r.json));
    },
  })),

  // ─────────────────────── 实探：12 张食物插图（历史上全 404） ───────────────────────
  {
    route: '/pic/', label: 'GET /pic/<key>.png × catalog', mode: 'probe',
    run: async () => {
      const s = await hit(P + '/state');
      let keys = [];
      try { keys = Object.keys(JSON.parse(s.buf.toString('utf8')).catalog || {}); } catch { /* ignore */ }
      if (!keys.length) return bad('拿不到 catalog，无法核对图片');
      const miss = [];
      for (const key of keys) {
        const r = await hit(P + '/pic/' + key + '.png');
        if (r.error || r.status !== 200 || !/image\//.test(r.ct)) {
          miss.push(key + '(' + (r.error || r.status + ' ' + (r.ct || '?')) + ')');
        }
      }
      return miss.length ? bad(miss.length + '/' + keys.length + ' 张异常：' + miss.slice(0, 3).join(' '))
        : good(keys.length + ' 张全 200 image/*');
    },
  },
  // R69 点击音效：旧 dsh-pet 的 click-duck.wav 必须真的能下载（否则点击静音且无报错）。
  {
    route: '/meme/', label: 'GET /meme/生气.png（R71 表情包静态资源）', mode: 'probe',
    async run() {
      const r = await hit(P + '/meme/' + encodeURIComponent('生气') + '.png');
      if (r.error) return bad(r.error);
      return r.status === 200 && /image\/png/.test(r.ct) && r.buf.length > 10_000
        ? good(r.status + ' ' + r.buf.length + 'B')
        : bad('表情包异常：' + r.status + ' ' + r.ct + ' ' + r.buf.length + 'B');
    },
  },
  {
    route: '/desktop', label: 'GET /desktop（R71 桌面模式独立页）', mode: 'probe',
    async run() {
      const r = await hit(P + '/desktop');
      if (r.error) return bad(r.error);
      return r.status === 200 && /text\/html/.test(r.ct) && /runtime\/renderer\.js/.test(r.buf.toString('utf8'))
        ? good(r.status + ' ' + r.buf.length + 'B')
        : bad('桌面页异常：' + r.status + ' ' + r.ct + ' ' + r.buf.length + 'B');
    },
  },
  {
    route: '/desktop.js', label: 'GET /desktop.js（R71 桌面独立渲染器）', mode: 'probe',
    async run() {
      const r = await hit(P + '/desktop.js');
      if (r.error) return bad(r.error);
      return r.status === 200 && /javascript/.test(r.ct) && /SPG_RUNTIME|desktop/.test(r.buf.toString('utf8'))
        ? good(r.status + ' ' + r.buf.length + 'B')
        : bad('desktop.js 异常：' + r.status + ' ' + r.ct + ' ' + r.buf.length + 'B');
    },
  },
  {
    route: '/runtime/renderer.js', label: 'GET /runtime/renderer.js（图集渲染器源码）', mode: 'probe',
    async run() {
      const r = await hit(P + '/runtime/renderer.js');
      if (r.error) return bad(r.error);
      return r.status === 200 && /javascript/.test(r.ct) && r.buf.length > 10_000
        ? good(r.status + ' ' + r.buf.length + 'B')
        : bad('renderer.js 异常：' + r.status + ' ' + r.ct + ' ' + r.buf.length + 'B');
    },
  },
  {
    route: '/chat', label: 'POST /chat（空 body 不落盘）', mode: 'probe',
    async run() {
      const r = await hit(P + '/chat', { method: 'POST', body: {} });
      return r.status === 200 && r.json && r.json.ok === false && r.json.reason === 'empty'
        ? good(r.status + ' reason=empty')
        : bad(r.status + ' ' + JSON.stringify(r.json));
    },
  },
  { route: '/chat/reset', label: 'POST /chat/reset', mode: 'skip', why: '会清空用户对话历史' },
  { route: '/desktop/launch', label: 'POST /desktop/launch', mode: 'skip', why: '会真的拉起 Electron 桌面壳' },
  { route: '/desktop/close', label: 'POST /desktop/close', mode: 'skip', why: '会关闭用户正在用的桌面壳' },
  { route: '/whisper', label: 'POST /whisper', mode: 'skip', why: '会调用模型并驱动宠物说话' },
  {
    route: '/sound/', label: 'GET /sound/click-duck.wav', mode: 'probe',
    async run() {
      const r = await hit(P + '/sound/click-duck.wav');
      if (r.error) return bad(r.error);
      if (r.status !== 200 || !/audio\/wav/.test(r.ct) || r.buf.length < 1000) {
        return bad('点击音效异常：' + r.status + ' ' + r.ct + ' ' + r.buf.length + 'B');
      }
      return good('200 audio/wav ' + r.buf.length + 'B');
    },
  },

  // ───────────────────────── 仅守卫：有副作用，只验 403 ─────────────────────────
  ...['/reload', '/backup/save', '/meal/token', '/clear', '/grant', '/reset', '/mood/stop', '/runtime/enable'].map((route) => ({
    route, label: 'POST ' + route + '（守卫）', mode: 'guard',
    run: async () => {
      const r = await hit(P + route, { method: 'POST', body: {} });
      if (r.error) return bad(r.error);
      return r.status === 403 && r.json && r.json.reason === 'dev-only'
        ? good('403 dev-only')
        : bad('期望 403 dev-only，实际 ' + r.status + ' ' + JSON.stringify(r.json && r.json.reason));
    },
  })),

  // ───────────────────────── 未探：真实副作用，交给 run.ps1 ─────────────────────────
  { route: '/start', label: 'POST /start', mode: 'skip', why: '会真的开一轮番茄钟' },
  { route: '/abandon', label: 'POST /abandon', mode: 'skip', why: '会把相位打回 idle 并落盘' },
  { route: '/undo', label: 'POST /undo', mode: 'skip', why: '刚放弃过时会真的恢复那一轮' },
  { route: '/meal', label: 'POST /meal', mode: 'skip', why: '会消耗饭票并进背包' },
  { route: '/wait-open', label: 'GET /wait-open', mode: 'skip', why: '没有 openAt 时会挂满 20s 长轮询' },
  { route: '/click', label: 'POST /click', mode: 'skip', why: '会开 11s 用户动作窗口，把宠物按在站姿' },
  { route: '/mood/say', label: 'POST /mood/say', mode: 'skip', why: '会驱动宠物说话' },
  { route: '/mood/resync', label: 'POST /mood/resync', mode: 'skip', why: '会驱动姿态重投' },
  // ── WP4 委托：以下四条需要"活的用户状态 / 模型 / 真实可见性事件"，不做副作用探针 ──
  // /presence          需要真实的 visibilitychange；探它会写 app.open/app.hide，
  //                    若在 23:00–24:00 探，会让当晚「十一点前放我睡觉」误判失败。
  // /quests/chat       需要一场进行中的对话；探它会替用户回一句、推进轮次预算。
  // /quests/teach/retry 需要用户的 skipCount；探它会改节奏状态，连点 3 次会停一周。
  // /quests/teach/review 需要真实的 state.talks；探它会把最近一条标成已复习。
  // 能实探的错误分支（claim 未知 id / teach 空文本）已经在上面的 probe 区登记。
  { route: '/presence', label: 'POST /presence', mode: 'skip', why: '需要真实可见性事件；会写 app.open/hide，可能破坏当晚的宵禁委托' },
  { route: '/quests/chat', label: 'POST /quests/chat', mode: 'skip', why: '需要一场进行中的对话；会消耗用户的一轮回答' },
  { route: '/quests/teach/retry', label: 'POST /quests/teach/retry', mode: 'skip', why: '需要用户的 skipCount；会改节奏状态（连点 3 次停一周）' },
  { route: '/quests/teach/review', label: 'POST /quests/teach/review', mode: 'skip', why: '需要真实的 state.talks；会改最近一条的 reviewed' },
];

// ─────────────────────────── 覆盖率自证：与 routes.js 对账 ───────────────────────────
let declared = null;
try {
  const src = readFileSync(new URL('../adapters/dsh/routes.js', import.meta.url), 'utf8')
    + readFileSync(new URL('../adapters/dsh/desktop-routes.js', import.meta.url), 'utf8');
  declared = [...src.matchAll(/rest\s*===\s*'([^']+)'/g)].map((m) => m[1]);
  if (/rest\.startsWith\('\/pic\/'\)/.test(src)) declared.push('/pic/');
  if (/rest\.startsWith\('\/sound\/'\)/.test(src)) declared.push('/sound/');
  if (/rest\.startsWith\('\/meme\/'\)/.test(src)) declared.push('/meme/');
} catch { declared = null; }

const covered = new Set(entries.map((e) => e.route));
const missing = declared ? declared.filter((r) => !covered.has(r)) : [];
const stale = declared ? [...covered].filter((r) => !declared.includes(r)) : [];
if (missing.length) {
  for (const r of missing) {
    rows.push({ route: r, label: '未登记的入口 ' + r, mode: 'probe', ok: false, detail: 'routes.js 里有它，探针表里没有 —— 给它一个 probe/guard/skip 分类' });
  }
}

// ─────────────────────────────── 执行 ───────────────────────────────
// 注意：探针可以"运行时跳过"（例如用户正在专注时不去点 /pause），跳过的原因会打出来，
// 但**跳过不等于通过** —— 覆盖数里单独计，不与断言数混在一起。
for (const e of entries) {
  if (e.mode === 'skip') { rows.push({ route: e.route, label: e.label, mode: 'skip', ok: null, detail: e.why }); continue; }
  const res = await e.run();
  if (res.skip) { rows.push({ route: e.route, label: e.label, mode: 'skip', ok: null, detail: res.detail }); continue; }
  rows.push({ route: e.route, label: e.label, mode: e.mode, ok: res.ok, detail: res.detail });
}

const failed = rows.filter((r) => r.ok === false);
const countRoutes = (m) => new Set(rows.filter((r) => r.mode === m).map((r) => r.route).filter(Boolean)).size;
const totalRoutes = new Set(entries.map((e) => e.route)).size;

if (JSON_OUT) {
  console.log(JSON.stringify({
    base: BASE,
    rows,
    failed: failed.length,
    coverage: {
      total: totalRoutes,
      probed: countRoutes('probe'),
      guardOnly: countRoutes('guard'),
      skipped: countRoutes('skip'),
      declared: declared ? declared.length : null,
      missingFromProbe: missing,
      staleInProbe: stale,
    },
  }, null, 2));
} else {
  for (const r of rows) {
    const tag = r.ok === null ? '  – ' : (r.ok ? '  ✓ ' : '  ✗ ');
    console.log(tag + String(r.label).padEnd(40) + r.detail);
  }
  const skipRows = rows.filter((r) => r.mode === 'skip');
  console.log('\n覆盖：' + totalRoutes + ' 个入口 = ' + countRoutes('probe') + ' 实探 + ' + countRoutes('guard') + ' 仅守卫 + ' + countRoutes('skip') + ' 未探');
  if (skipRows.length) {
    console.log('未探（有意跳过，原因是真实副作用）：');
    for (const r of skipRows) console.log('  – ' + String(r.label).padEnd(32) + r.detail);
  }
  if (declared) console.log('对账：routes.js 声明 ' + declared.length + ' 个入口，探针表 ' + totalRoutes + ' 个');
  if (stale.length) console.log('提示：探针表里这些入口在 routes.js 已不存在（可删）：' + stale.join(', '));
  console.log(failed.length ? '\n✗ ' + failed.length + ' 项失败' : '\n✓ ' + rows.filter((r) => r.ok === true).length + ' 项断言全过');
}

// 不用 process.exit：Windows 上带着 undici 的 keep-alive 套接字硬退会触发
// libuv 断言（UV_HANDLE_CLOSING），退出码被污染成 1。设 exitCode 让它自然收尾。
process.exitCode = failed.length ? 1 : 0;
