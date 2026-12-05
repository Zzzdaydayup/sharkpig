import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';
import { buildSystemPrompt, buildUserPrompt, parseJson } from '../../adapters/dsh/pig-llm.js';
import { pickWordForDay } from '../../core/arcade-word.js';

// 一个进程只能有一个宿主（DSH_HOME 是进程级变量），所以整个文件共用一个
const dataHome = mkdtempSync(join(tmpdir(), 'spg-it-'));
// 本套件验证旧回退路径（dsh-pet director）；新默认开启的行为由 runtime.test.mjs 覆盖。
const host = await createHost({ port: 0, dataHome, runtime: 'off' });

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p + ' 状态码');
  return r.json();
};
const post = async (p, body) => {
  const r = await fetch(host.url + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: r.status, body: await r.json() };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const localDay = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
};
const SAVE_PATH = join(dataHome, 'dsh-pet', 'sharkpig-games.json');

// ---------------------------------------------------------------- 桩模型（不打真模型）
/**
 * 给宿主插一个假 ctx.llm + ctx.agentDefaultModel。
 * script 每一项可以是：
 *   · 字符串：模型正文（会包成 text-delta + finish:stop）；
 *   · { text, delay }：延迟 delay 毫秒再吐正文（测"同一时刻只允许一场对话"）；
 *   · { throw:'TimeoutError' }：stream 同步抛错（模拟 1.2s 超时/传输错误）；
 *   · { finish:'error', code:'RATE_LIMIT' }：正常流但终止形态是失败。
 * script 只剩一项时，后续调用都复用它（方便"同一句话连聊两轮"）。
 * 每次都记下 stream(options)，测试可以断言提示词/超时/effort 真的传出去了。
 */
function stubLlm(script = []) {
  const state = { calls: [], script: [...script] };
  const next = () => (state.script.length > 1 ? state.script.shift() : state.script[0]);
  host.ctx.llm = {
    stream(options) {
      state.calls.push(options);
      const step = next();
      if (step && typeof step === 'object' && step.throw) {
        const error = new Error(step.throw);
        error.name = step.throw;
        throw error;
      }
      if (step && typeof step === 'object' && step.finish) {
        return (async function* () {
          yield { type: 'finish', reason: { kind: step.finish, failure: { code: step.code || 'UNKNOWN', message: 'stub' } } };
        })();
      }
      const text = typeof step === 'string' ? step : String((step && step.text) || '');
      const delay = step && typeof step === 'object' && Number(step.delay) > 0 ? Number(step.delay) : 0;
      return (async function* () {
        if (delay) await new Promise((r) => setTimeout(r, delay));
        yield { type: 'text-delta', text };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
    async resolveModelInfo() {
      return { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }], defaultEffort: 'high' } };
    },
  };
  host.ctx.agentDefaultModel = { currentSelection: () => ({ provider: 'stub', model: 'stub-1' }) };
  return state;
}
function unplugLlm() {
  delete host.ctx.llm;
  delete host.ctx.agentDefaultModel;
}
const jsonLine = (move, line, teased = false) => JSON.stringify({ move, line, teased });
/** failed 收场时唯一允许的固定句（AI-SADDLE.md §4 的 wrap 变体） */
const WRAP_LINES = ['行，我记住了', '我记下了，今日够了', '收工，我去躺会儿', '好，那我不问了'];
/** 桥回 ok 里的对话内容（失败时 line 为空、close 为 true） */
const lastPigTurn = (body) => (body.convo.turns || []).filter((t) => t.who === 'pig').at(-1) || null;

test('/state 契约：扁平快照、idle 起步、目录 12 种', async () => {
  const s = await get('/sharkpig-games/state');
  assert.equal(s.ok, true);
  assert.equal(s.phase, 'idle');
  assert.equal(Object.keys(s.catalog).length, 12);
  // 角色档案由宿主下发：前端靠它找 DOM / 拼素材 URL（换角色包时不用改代码）
  assert.equal(typeof s.character, 'object');
  assert.equal(s.character.name.length > 0, true);
  assert.equal(s.character.route.startsWith('/'), true);
  assert.ok(s.character.assetVersion >= 1);
  for (const k of ['remainMs', 'totalMs', 'focusSec', 'canteen', 'inventory', 'settings', 'debug', 'catalog']) {
    assert.ok(k in s, '/state 缺字段：' + k);
  }
  assert.equal(typeof s.canteen.satiety, 'number');
  assert.equal(typeof s.canteen.thirst, 'number');
  assert.equal(s.remainMs, 0);
  assert.equal(typeof s.canteen.decayMin?.satiety, 'number');   // 前端画进度条要用
  assert.equal(typeof s.canteen.fullGuard, 'number');
});

test('存档写在独立数据目录，不碰 ~/.dsh', async () => {
  const save = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
  assert.equal(existsSync(save), true, '独立存档没落盘：' + save);
});

test('番茄钟：/start → focus，时长被夹到 ≥60s', async () => {
  const r = await post('/sharkpig-games/start', { focusSec: 3 });
  assert.equal(r.status, 200);
  assert.equal(r.body.phase, 'focus');
  assert.equal(r.body.totalMs, 60_000);
  assert.ok(r.body.remainMs > 57_000 && r.body.remainMs <= 60_000, '倒计时不对：' + r.body.remainMs);
});

test('专注态：宠物拿到锁、被要求播站岗、菜单三项已注册', async () => {
  // 站岗不是立刻发的：姿态引擎要先等宠物让路，实测 1~2 秒，别假设精确时刻
  let pet = await get('/dsh-pet-7340/_now');
  for (let i = 0; i < 16 && pet.anim?.name !== '番茄钟-站岗'; i += 1) {
    await sleep(250);
    pet = await get('/dsh-pet-7340/_now');
  }
  assert.equal(pet.anim?.name, '番茄钟-站岗');
  assert.ok(pet.lockId, '专注态没拿到宠物锁');
  assert.equal(pet.items.length, 3, '菜单项数量不对：' + JSON.stringify(pet.items));
  assert.ok(pet.items.some((i) => i.label.includes('番茄钟')), '菜单里没有番茄钟项');
  assert.ok(pet.items.every((i) => i.owner === '🐷 鲨猪'), '菜单 owner 不对');
});

test('放弃：离开 focus 并释放宠物锁', async () => {
  const r = await post('/sharkpig-games/abandon');
  assert.notEqual(r.body.phase, 'focus');
  await sleep(400);
  const pet = await get('/dsh-pet-7340/_now');
  assert.equal(pet.lockId, null, '放弃后锁没释放');
});

test('暂停/继续：暂停期间不倒数，继续后从剩余处接着走', async () => {
  const started = await post('/sharkpig-games/start', { focusSec: 60 });
  assert.equal(started.body.phase, 'focus');

  const paused = await post('/sharkpig-games/pause');
  assert.equal(paused.body.phase, 'paused');
  const left = paused.body.remainMs;
  assert.ok(left > 0 && left <= 60_000, '暂停剩余不对：' + left);

  await sleep(1200);
  const still = await get('/sharkpig-games/state');
  assert.equal(still.phase, 'paused');
  assert.equal(still.remainMs, left, '暂停期间倒计时不该走');

  const resumed = await post('/sharkpig-games/resume');
  assert.equal(resumed.body.phase, 'focus');
  assert.ok(resumed.body.remainMs > left - 2000 && resumed.body.remainMs <= left, '继续后没从剩余处接着算：' + resumed.body.remainMs);

  await post('/sharkpig-games/abandon');
});

test('完成一轮：tick 触发结算，相位切 break、轮数 +1、发奖', async () => {
  await post('/sharkpig-games/start', { focusSec: 60 });
  // 把磁盘上的 endsAt 拨到过去，再让插件重读存档 —— 等价于"这一轮时间到了"，但不用真等 60 秒
  const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
  const j = JSON.parse(readFileSync(savePath, 'utf8'));
  j.pomodoro.phase = 'focus';
  j.pomodoro.endsAt = Date.now() - 1000;
  writeFileSync(savePath, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);

  const before = await get('/sharkpig-games/state');
  const roundsBefore = before.roundsTotal;
  let s = before;
  for (let i = 0; i < 24 && s.phase === 'focus'; i += 1) {
    await sleep(250);
    s = await get('/sharkpig-games/state');
  }
  assert.equal(s.phase, 'break', '结算后没进休息：' + s.phase);
  assert.equal(s.roundsTotal, roundsBefore + 1, '轮数没 +1');
  assert.ok(s.lastReward && s.lastReward.type, '没有发奖记录');
  assert.ok(s.breakLong === false || s.breakLong === true, 'breakLong 字段缺失');
});

test('打断计数：暂停过的这一轮，完成时 interruptsTotal 会累加', async () => {
  const before = await get('/sharkpig-games/state');
  await post('/sharkpig-games/start', { focusSec: 60 });
  await post('/sharkpig-games/pause');    // 打断 +1
  await post('/sharkpig-games/resume');
  const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
  const j = JSON.parse(readFileSync(savePath, 'utf8'));
  j.pomodoro.phase = 'focus';
  j.pomodoro.endsAt = Date.now() - 1000;
  writeFileSync(savePath, JSON.stringify(j, null, 2), 'utf8');
  await post('/sharkpig-games/reload');

  let s = await get('/sharkpig-games/state');
  for (let i = 0; i < 24 && s.phase === 'focus'; i += 1) { await sleep(250); s = await get('/sharkpig-games/state'); }
  assert.notEqual(s.phase, 'focus');
  assert.equal(s.interruptsTotal, before.interruptsTotal + 1, '打断数没进总账（清零后才能取值的坑）');
});

test('专注中喂食：也照常演进食片（快速投喂已删除），吃完站岗接回来', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  await post('/sharkpig-games/start', { focusSec: 60 });
  const before = await get('/sharkpig-games/state');
  assert.equal(before.phase, 'focus', '前置失败：没进专注');
  const t0 = Date.now();
  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.notEqual(r.body.ok, false, '专注中喂食被拒：' + r.body.reason);
  // 快速投喂已删除：响应里不该再有 quick 字段
  assert.equal(r.body.quick, undefined, 'quick 字段应该已经删掉');
  assert.ok(r.body.canteen.satiety > before.canteen.satiety, '喂食没涨饱食');
  assert.ok(r.body.applied && r.body.applied.food > 0, '缺少实际涨幅字段');
  const anim = (await get('/dsh-pet-7340/_events')).events
    .filter((e) => e.kind === 'anim' && Number(e.at) >= t0);
  assert.ok(
    anim.some((e) => String(e.detail).includes('进食-张嘴接食')),
    '专注中也应该投进食片，实际=' + JSON.stringify(anim.map((e) => e.detail)),
  );
  // 站岗要在吃完后被接回来（guard 重播闸只避开动作窗口）
  let backGuard = false;
  for (let i = 0; i < 40; i += 1) {
    await sleep(400);
    const evs = (await get('/dsh-pet-7340/_events')).events;
    if (evs.some((e) => e.kind === 'anim' && Number(e.at) >= t0 && String(e.detail).includes('番茄钟-站岗'))) {
      backGuard = true;
      break;
    }
  }
  assert.ok(backGuard, '吃完站岗没有回来');
  await post('/sharkpig-games/abandon');
});

test('强制状态：好饱时真的播「状态-好饱」段（走姿态引擎的新纯规则）', async () => {
  // 先清掉上一条用例留下的姿态/让路记账，再喂到好饱
  await post('/sharkpig-games/mood/stop');
  await sleep(300);
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 96, thirst: 60 });
  let pet = await get('/dsh-pet-7340/_now');
  for (let i = 0; i < 60 && !String(pet.anim?.name || '').includes('状态-好饱'); i += 1) {
    await sleep(250);
    pet = await get('/dsh-pet-7340/_now');
  }
  if (!String(pet.anim?.name || '').includes('状态-好饱')) {
    const s = await get('/sharkpig-games/state');
    assert.fail('没进好饱姿态，最后片段=' + String(pet.anim?.name || '无')
      + ' mood=' + s.canteen.mood.code + ' sat=' + Math.round(s.canteen.satiety)
      + ' busy=' + JSON.stringify(s.debug.moodAnim.actionBusy)
      + ' locked=' + s.debug.locked
      + ' moodAnim=' + JSON.stringify({ phase: s.debug.moodAnim.phase, code: s.debug.moodAnim.code, lastClip: s.debug.moodAnim.lastClip, blocked: s.debug.moodAnim.pose && s.debug.moodAnim.pose.blocked })
      + ' lastPetError=' + JSON.stringify(s.debug.moodAnim.lastPetError));
  }
});

test('工作状态：不进入昏迷姿态（否则会和工作动画来回切）', async () => {
  // 先喂成昏迷（satiety/thirst 都 <15），再打开"工作状态"开关
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 5, thirst: 5 });
  await post('/dsh-pet-7340/_work', { state: 'working' });
  await sleep(1500);

  const pet = await get('/dsh-pet-7340/_now');
  const clip = String(pet.anim?.name || '');
  assert.ok(!clip.includes('状态-昏迷'), '工作状态下不该投昏迷，实际投了：' + clip);

  // 关掉工作状态后，下一次 tick 应该重新躺下
  await post('/dsh-pet-7340/_work', { state: 'idle' });
  let entered = '';
  for (let i = 0; i < 40; i += 1) {
    await sleep(250);
    entered = String((await get('/dsh-pet-7340/_now')).anim?.name || '');
    if (entered.includes('状态-昏迷')) break;
  }
  assert.ok(entered.includes('状态-昏迷'), '不工作之后没有回到昏迷，最后片段=' + entered);
});

test('点宠物：开一个用户动作窗口，期间不再投昏迷（避免把点击动作顶掉）', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 5, thirst: 5 });
  // 等它躺下
  let clip = '';
  for (let i = 0; i < 40; i += 1) {
    await sleep(250);
    clip = String((await get('/dsh-pet-7340/_now')).anim?.name || '');
    if (clip.includes('状态-昏迷')) break;
  }
  assert.ok(clip.includes('状态-昏迷'), '前置失败：没进入昏迷，最后片段=' + clip);

  const before = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim').length;
  assert.equal((await post('/sharkpig-games/click')).status, 200);
  await sleep(2200);
  const fresh = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim').slice(before);
  // 2026-12-02：点击回应改由编排器播（dsh-pet 的 animations.clicks 已清空）。
  // 窗口内允许出现「点击回应-*」，但绝不允许姿态帧（昏迷/好饱）把点击动作顶掉。
  const poses = fresh.filter((e) => /状态-(昏迷|好饱)/.test(String(e.detail)));
  assert.deepEqual(poses, [], '用户动作窗口内又投了姿态帧（会把点击动作顶掉）：' + JSON.stringify(fresh.map((e) => e.detail)));
});

test('点宠物：用户动作窗口必须真的被 /state 看见（快照不能缓存旧值）', async () => {
  // 回归：snapshot 曾把 actionBusyUntil 解构在工厂创建那一刻，之后 markAction 再怎么改，
  // /state 读到的永远是 0 —— 表现就是「点了它，动作还是被姿态循环顶掉」。
  const r = await post('/sharkpig-games/click');
  assert.equal(r.status, 200);
  const s = await get('/sharkpig-games/state');
  assert.ok(s.debug.moodAnim.actionBusyFor > 8000, '/click 之后 actionBusyFor 应接近 11000，实际=' + s.debug.moodAnim.actionBusyFor);
});

test('菜单里的「猪猪食堂」只是开面板：不建租约、不改正在演的租约（2026-12-02 起没有手工窗口）', async () => {
  const before = await get('/sharkpig-games/state');
  await post('/sharkpig-games/menu/action', { label: '🐷 猪猪食堂' });
  const after = await get('/sharkpig-games/state');
  const b = before.debug.director?.lease;
  const a = after.debug.director?.lease;
  if (b) {
    assert.equal(a?.kind, b.kind, '开面板不该换掉正在演的租约（kind 变了）');
    assert.equal(a?.clip, b.clip, '开面板不该换片');
  } else {
    assert.ok(!a || a.kind !== 'user-touch', '开面板不该播点击回应');
  }
  const bFor = before.debug.moodAnim.actionBusy.forMs;
  const aFor = after.debug.moodAnim.actionBusy.forMs;
  assert.ok(aFor <= bFor + 300, '开面板不该延长占屏时间：' + bFor + ' → ' + aFor);
});

test('昏迷时喂食：走快速投喂（不播进食动画、不开动作窗口），小猪不该站起来演 12 秒', async () => {
  // 前面的用例可能还压着 11 秒的用户动作窗口，先等它清空
  for (let i = 0; i < 60; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 4, satiety: 5, thirst: 5 });
  let phase = '';
  for (let i = 0; i < 60; i += 1) {
    await sleep(250);
    phase = (await get('/sharkpig-games/state')).debug.moodAnim.phase;
    if (phase === 'looping') break;
  }
  assert.equal(phase, 'looping', '前置失败：没有进入昏迷循环（当前租约=' + JSON.stringify((await get('/sharkpig-games/state')).debug.director?.lease) + '）');

  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.equal(r.status, 200);
  assert.equal(r.body.quick, undefined, 'quick 字段应该已经删掉（昏迷时也只走一条路）');
  const s = await get('/sharkpig-games/state');
  assert.equal(s.debug.moodAnim.actionBusy.name, 'eat', '喂食应开 eat 动作窗口，实际=' + s.debug.moodAnim.actionBusy.name);
  const evs = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim');
  assert.ok(evs.some((e) => String(e.detail).includes('进食')), '没有投进食动画：' + JSON.stringify(evs.slice(-3).map((e) => e.detail)));
});

test('强制姿态期间：除了「点宠物」没有任何接口能把动作窗口压长（举一反三）', async () => {
  // 这是 2026-11-27 那一串 bug 的总闸：任何新接口只要忘了判断 mood，这里就会红。
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 4, satiety: 5, thirst: 5 });
  for (let i = 0; i < 80; i += 1) {
    await sleep(250);
    const s = await get('/sharkpig-games/state');
    if (s.debug.moodAnim.phase === 'looping' && s.debug.moodAnim.actionBusy.forMs === 0) break;
  }
  assert.equal((await get('/sharkpig-games/state')).canteen.mood.code, 'faint', '前置失败：不是昏迷');

  const endpoints = [
    ['/sharkpig-games/feed', { key: 'snack.corn' }],
    ['/sharkpig-games/exchange', { key: 'snack.noodle' }],
    ['/sharkpig-games/menu/action', { label: '🐷 猪猪食堂' }],
    ['/sharkpig-games/menu/action', { label: '🍅 番茄钟' }],
    ['/sharkpig-games/mood/say', { kind: 'click' }],
    ['/sharkpig-games/meal/token', { n: 1 }],
    ['/sharkpig-games/settings', { quiet: true }],
    ['/sharkpig-games/pos', { x: 0.5, y: 0.5 }],
  ];
  for (const [p, b] of endpoints) {
    await post(p, b);
    const s = await get('/sharkpig-games/state');
    const busy = s.debug.moodAnim.actionBusy;
    const REAL = new Set(['pet-click', 'menu-action', 'eat', 'aftertaste', 'walk', 'celebrate']);
    assert.ok(busy.forMs <= 2500 || REAL.has(busy.name), p + ' 在昏迷期间压了 ' + busy.forMs + 'ms（name=' + busy.name + '），姿态会被按住');
  }

  // 只有「点宠物」可以开长窗口
  await post('/sharkpig-games/click');
  const s2 = await get('/sharkpig-games/state');
  assert.ok(s2.debug.moodAnim.actionBusy.forMs > 8000, '/click 应该仍然开长窗口');
});

test('放桌上：小猪会走过去、再吃起来（不能只扣食物不演）', async () => {
  for (let i = 0; i < 60; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 20, thirst: 20 });
  const r = await post('/sharkpig-games/feed', { key: 'snack.corn', mode: 'place', x: 0.72, y: 0.62, from: { x: 0.5, y: 0.5 } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, '放桌上失败：' + (r.body.reason || ''));
  await sleep(1000);
  const evs = (await get('/dsh-pet-7340/_events')).events;
  assert.ok(evs.some((e) => e.kind === 'position'), '没有走过去：' + JSON.stringify(evs.slice(-3)));
  let ate = false;
  for (let i = 0; i < 40; i += 1) {
    await sleep(400);
    const anim = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim');
    if (anim.some((e) => String(e.detail).includes('进食'))) { ate = true; break; }
  }
  assert.ok(ate, '走过去之后没有投进食动画');
  // 放桌上必须是「背身猛吃」那段，不能串到直接喂的新片段上
  const animAll = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim');
  assert.ok(
    animAll.some((e) => String(e.detail).includes('进食-快吃')),
    '放桌上应投「进食-快吃」，实际=' + JSON.stringify(animAll.slice(-3).map((e) => e.detail)),
  );
});

test('直接喂：投的是接食片（不是放桌上的猛吃片）', async () => {
  for (let i = 0; i < 60; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 20, thirst: 20 });
  // _events 只回最近 80 条、且跨用例累积：用时间锚点取"这次投喂之后"的事件
  const t0 = Date.now();
  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, '直接喂失败：' + (r.body.reason || ''));
  const all = (await get('/dsh-pet-7340/_events')).events;
  const anim = all.filter((e) => e.kind === 'anim' && Number(e.at) >= t0);
  assert.ok(
    anim.some((e) => String(e.detail).includes('进食-张嘴接食')),
    '直接喂应投「进食-张嘴接食」，实际=' + JSON.stringify(anim.map((e) => e.detail)),
  );
  assert.ok(
    !anim.some((e) => String(e.detail).includes('进食-快吃')),
    '直接喂不该投放桌上的「进食-快吃」：' + JSON.stringify(anim.map((e) => e.detail)),
  );
});

test('放桌上吃完之后：自己回到好饱/昏迷，不能停在待机（收尾不许盖姿态）', async () => {
  for (let i = 0; i < 80; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 8, satiety: 96, thirst: 96 });
  for (let i = 0; i < 60; i += 1) {
    await sleep(250);
    const s = await get('/sharkpig-games/state');
    if (s.canteen.mood.code === 'full' && s.debug.moodAnim.phase === 'looping') break;
  }
  const r = await post('/sharkpig-games/feed', { key: 'snack.corn', mode: 'place', x: 0.75, y: 0.6, from: { x: 0.5, y: 0.5 } });
  assert.equal(r.body.ok, true, '放桌上失败：' + (r.body.reason || ''));

  // 吃完（含回味）之后必须回到姿态，不能停在待机
  let last = '';
  for (let i = 0; i < 80; i += 1) {
    await sleep(300);
    const evs = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim');
    last = String(evs.at(-1)?.detail || '');
    if (last.includes('好饱') || last.includes('昏迷')) break;
  }
  assert.ok(last.includes('好饱') || last.includes('昏迷'), '吃完停在：' + last + '（应该回到姿态）');
});

test('食物插图：/pic/<key>.png 必须真的返回图片（搬路由时少退一层目录会导致全站图片 404）', async () => {
  const r = await fetch(host.url + '/sharkpig-games/pic/snack.corn.png');
  assert.equal(r.status, 200, '食物插图 404 了');
  assert.equal(r.headers.get('content-type'), 'image/png');
  const buf = new Uint8Array(await r.arrayBuffer());
  assert.ok(buf.length > 1000, '图片太小：' + buf.length);
  assert.deepEqual([buf[0], buf[1], buf[2]], [0x89, 0x50, 0x4e], '不是 PNG');
});

test('强制姿态期间被塞进一个"随机动作"：姿态要在 3 秒内抢回画面（转盘/碎碎念的副作用）', async () => {
  for (let i = 0; i < 80; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 6, satiety: 96, thirst: 96 });
  for (let i = 0; i < 60; i += 1) {
    await sleep(250);
    const s = await get('/sharkpig-games/state');
    if (s.canteen.mood.code === 'full' && s.debug.moodAnim.phase === 'looping') break;
  }
  // 不经我们同意，直接给宠物塞一段随机动作（客户端附带动作就是这么来的）
  await fetch(host.url + '/dsh-pet-7340/anim?pet=sharkpig1&surface=web', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '小动作-挠头' }),
  });
  let clip = '';
  for (let i = 0; i < 16; i += 1) {
    await sleep(250);
    const evs = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim');
    clip = String(evs.at(-1)?.detail || '');
    if (clip.includes('好饱') || clip.includes('昏迷')) break;
  }
  assert.ok(clip.includes('好饱') || clip.includes('昏迷'), '被随机动作带走了，3 秒内没抢回来，最后片段=' + clip);
});

test('饱到 100 也能继续吃：95 上限已取消（用户决定 2026-11-28）', async () => {
  for (let i = 0; i < 80; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 99, thirst: 99 });
  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, '应允许继续吃，实际 reason=' + r.body.reason);
  const s = await get('/sharkpig-games/state');
  assert.ok(s.canteen.satiety <= 100, '数值必须夹在 100，实际=' + s.canteen.satiety);
});

test('食堂：补库存 + 喂食会抬高饱食度', async () => {
  const g = await post('/sharkpig-games/grant', { key: 'snack.corn', n: 2, satiety: 40, thirst: 40 });
  assert.notEqual(g.body.ok, false, 'grant 被拒绝：' + g.body.reason);
  const before = g.body.canteen.satiety;
  const f = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.notEqual(f.body.ok, false, 'feed 被拒绝：' + f.body.reason);
  assert.ok(f.body.canteen.satiety > before, `喂食没生效：${before} → ${f.body.canteen.satiety}`);
});

test('心情：/mood/eval 是纯函数探针，不改真实数值', async () => {
  const before = await get('/sharkpig-games/state');
  const r = await post('/sharkpig-games/mood/eval', { satiety: 95, thirst: 50, prev: null, now: Date.now() });
  assert.equal(r.body.mood.code, 'full');
  const after = await get('/sharkpig-games/state');
  assert.equal(after.canteen.satiety, before.canteen.satiety);
});

test('设置：越界整份拒绝，合法值生效', async () => {
  const bad = await post('/sharkpig-games/settings', { focusSec: 10 });
  assert.equal(bad.body.ok, false);
  assert.deepEqual(bad.body.fields, ['focusSec']);
  const ok = await post('/sharkpig-games/settings', { focusSec: 300 });
  assert.notEqual(ok.body.ok, false);
  assert.equal(ok.body.settings.focusSec, 300);
});

test('转盘：没票拒绝，给了票能抽到并扣票', async () => {
  await post('/sharkpig-games/meal/token', { n: 0 });   // 启动时会自动补一张，先清零
  const none = await post('/sharkpig-games/meal');
  assert.equal(none.body.ok, false);
  assert.equal(none.body.reason, 'no-token');
  await post('/sharkpig-games/meal/token', { n: 1 });
  const got = await post('/sharkpig-games/meal');
  assert.notEqual(got.body.ok, false, '抽奖失败：' + got.body.reason);
  assert.ok(got.body.got && got.body.got.key, '没返回抽到的食材');
  assert.equal(got.body.canteen.meal.tokens, 0);
});

test('合成：3 份普通合出 1 份稀有', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.noodle', n: 3 });
  const r = await post('/sharkpig-games/exchange', { key: 'snack.noodle' });
  assert.notEqual(r.body.ok, false, '合成失败：' + r.body.reason);
  assert.equal(r.body.got.item.kind, 'snack');
  assert.equal(r.body.got.item.rarity, 'rare');
});

test('撤销放弃：放弃后能按剩余时长恢复成 focus', async () => {
  // 「没有记录时拒绝」由 core/pomodoro 的单测覆盖（这里受前面用例的 abandon 记录影响，不适合断言）
  await post('/sharkpig-games/start', { focusSec: 60 });
  await sleep(300);
  await post('/sharkpig-games/abandon');
  const back = await post('/sharkpig-games/undo');
  assert.notEqual(back.body.ok, false, '撤销失败：' + back.body.reason);
  assert.equal(back.body.phase, 'focus');
  await post('/sharkpig-games/abandon');
});

test('非法 body 被拒', async () => {
  const r = await fetch(host.url + '/sharkpig-games/start', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null',
  });
  const body = await r.json().catch(() => ({}));
  assert.ok(r.status === 400 || body.ok === false, '非法 body 既没 400 也没 ok:false（status=' + r.status + '）');
});

test('开发态接口需要 x-dsh-games-dev 头', async () => {
  const r = await fetch(host.url + '/sharkpig-games/grant', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(r.status, 403);
});

test('自检台：客户端心跳能被宿主看见，能力清单与事件都进环', async () => {
  const t0 = Date.now();
  const rep = await post('/sharkpig-games/debug/report', {
    caps: ['caps-1', 'fly-portal'], at: t0, ageSec: 3,
    href: 'http://test/', ua: 'node-test',
    poll: { ok: 7, err: 0, lastAt: t0, lastMs: 2 },
    events: [
      { at: t0, kind: 'fly.start', detail: { key: 'drink.tea' } },
      { at: t0 + 1, kind: 'toast', detail: { kind: 'reward', text: '东方树叶' } },
    ],
  });
  assert.equal(rep.body.ok, true);

  const c = await get('/sharkpig-games/debug/console');
  assert.ok(c.client, '宿主没收到客户端心跳');
  assert.deepEqual(c.client.caps, ['caps-1', 'fly-portal']);
  assert.equal(c.client.poll.ok, 7);
  assert.ok(Array.isArray(c.events) && c.events.some((e) => e.kind === 'fly.start'), '事件没有进环');
  assert.ok(c.server && c.server.feedFx && c.server.feedFx.clip, '服务端视图缺少叠层计划');

  // 文本视图（给 scripts/debug.ps1 用的那份）
  const txt = await fetch(host.url + '/sharkpig-games/debug/console?format=text');
  const body = await txt.text();
  assert.ok(txt.headers.get('content-type').includes('text/plain'), '文本视图 content-type 不对');
  assert.ok(body.includes('== 客户端 ==') && body.includes('fly-portal'), '文本视图缺客户端段');
});

// ---------------------------------------------------------------- WP4：委托接线

test('委托：/state.quests 投影形状、同日确定性、debug.events', async () => {
  const a = await get('/sharkpig-games/state');
  const b = await get('/sharkpig-games/state');
  assert.ok(a.quests && typeof a.quests === 'object', '/state 缺 quests');
  assert.equal(a.quests.day, localDay(), 'quests.day 不是今天');
  assert.equal(a.quests.list.length, 3, 'M1 应有且只有三张：' + JSON.stringify(a.quests.list.map((q) => q.id)));
  assert.deepEqual(a.quests.list.map((q) => q.id), b.quests.list.map((q) => q.id), '同日两次请求抽到了不同纸条');
  for (const q of a.quests.list) {
    for (const k of ['id', 'dim', 'text', 'how', 'where', 'doneLine', 'need', 'prog', 'done', 'claimed', 'needs', 'foot']) {
      assert.ok(k in q, 'quests.list 缺字段 ' + k);
    }
    assert.equal(typeof q.how, 'string', q.id + ' how 必须是字符串（可空）');
    // how 统一上限 22 字（和它说话的单句上限一致），不按条目开例外。
    if (q.how) assert.ok(q.how.length <= 22, q.id + ' how 超 22 字：' + q.how);
    assert.ok(q.doneLine.length > 0 && q.doneLine.length <= 16, q.id + ' doneLine 非法：' + q.doneLine);
    assert.ok(['canteen', 'focus', 'desktop', 'none'].includes(q.where), q.id + ' where 非法：' + q.where);
    assert.ok(q.prog >= 0 && q.prog <= q.need, q.id + ' 进度越界：' + q.prog + '/' + q.need);
  }
  assert.equal(a.quests.claimable, a.quests.list.filter((q) => q.done && !q.claimed).length);
  assert.ok(a.debug.events && Number.isFinite(a.debug.events.count) && Number.isFinite(a.debug.events.seq)
    && Array.isArray(a.debug.events.kinds), '/state.debug.events 形状不对');
});

test('presence：sendBeacon 的 text/plain 也收，≥10 分钟的离席才进 days.awayGaps', async () => {
  const before = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  const day = before.quests.day;
  const beforeGaps = (before.days && before.days[day] && Array.isArray(before.days[day].awayGaps))
    ? before.days[day].awayGaps.length : 0;
  const send = (body) => fetch(host.url + '/sharkpig-games/presence', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body,
  });
  assert.equal((await send('hidden=true')).status, 200);
  assert.equal((await send('hidden=false&awayMs=660000')).status, 200);   // 11 分钟：记
  assert.equal((await send('hidden=true')).status, 200);
  assert.equal((await send('hidden=false&awayMs=60000')).status, 200);    // 1 分钟：不记
  const after = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  const afterGaps = (after.days && after.days[day] && Array.isArray(after.days[day].awayGaps))
    ? after.days[day].awayGaps.length : 0;
  assert.equal(afterGaps, beforeGaps + 1, 'awayGaps 应该只多一段：' + JSON.stringify(after.days && after.days[day]));
});

test('长本事：teach 建对话并回模型句，chat 推进，喊停 = user-stop + talks 落盘', async () => {
  // 先把心情压回 ok：好饱时 wrap 从第 0 轮就允许，会让"首轮必不结束"的断言变脆
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  // 桩模型：只回一句引用题面的合法话，两次调用复用
  stubLlm([jsonLine('probe', '鱼嘴把岷江分成两股')]);

  const empty = await post('/sharkpig-games/quests/teach', { text: '   ' });
  assert.equal(empty.body.ok, false);
  assert.equal(empty.body.reason, 'text-empty');
  const long = await post('/sharkpig-games/quests/teach', { text: '字'.repeat(201) });
  assert.equal(long.body.ok, false);
  assert.equal(long.body.reason, 'text-too-long');

  const t = await post('/sharkpig-games/quests/teach', {
    text: '都江堰两千多年了还在用，它靠鱼嘴把岷江分成两股。',
  });
  assert.equal(t.body.ok, true, 'teach 失败：' + t.body.reason);
  assert.ok(Array.isArray(t.body.convo.turns) && t.body.convo.turns.length === 2, '首轮应写进 turns：' + JSON.stringify(t.body.convo.turns));
  assert.equal(t.body.convo.turns[0].who, 'user');
  assert.equal(t.body.convo.turns[1].who, 'pig');
  assert.equal(typeof t.body.line, 'string');
  assert.ok(t.body.line.length > 0 && t.body.line.length <= 22, '模型句长度不对：' + t.body.line);
  assert.equal(t.body.close, false, '第 1 轮不该收场');
  assert.equal(t.body.move, 'probe');
  assert.equal(t.body.debug.chat.source, 'model');

  const c = await post('/sharkpig-games/quests/chat', { text: '飞沙堰把沙子甩到外江，就是泄洪道。' });
  assert.equal(c.body.ok, true, 'chat 失败：' + c.body.reason);
  assert.equal(c.body.convo.turns.length, 4, '第 2 轮后应有 4 条：' + JSON.stringify(c.body.convo.turns));
  // 23:00 后第 2 轮会按规则自然收场（sleepy）；白天继续聊。两条都是文档行为，不在这里判死。
  if (c.body.close) {
    assert.equal(c.body.closeReason, 'sleepy', '深夜第 2 轮的收场原因：' + c.body.closeReason);
  }

  // 另开一场专门测「不聊了」：不受轮次与深夜规则影响
  const t2 = await post('/sharkpig-games/quests/teach', {
    text: '都江堰两千多年了还在用，它靠鱼嘴把岷江分成两股。',
  });
  assert.equal(t2.body.ok, true, '第二场 teach 失败：' + t2.body.reason);
  const stop = await post('/sharkpig-games/quests/chat', { close: true });
  assert.equal(stop.body.ok, true);
  assert.equal(stop.body.closeReason, 'user-stop');
  assert.equal(stop.body.convo.closeReason, 'user-stop');
  const save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.ok(Array.isArray(save.talks) && save.talks.length >= 1, '收场后 talks 没落盘');
  assert.equal(typeof save.talks.at(-1).text, 'string');

  const closed = await post('/sharkpig-games/quests/chat', { text: '还在吗' });
  assert.equal(closed.body.ok, false, '已收场的对话不该继续');
});

test('桩模型 happy path：合法 JSON 推进对话，请求带超时 / off 档 / 人设提示', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const stub = stubLlm([jsonLine('wonder', '沙子真的会甩出去吗')]);

  const t = await post('/sharkpig-games/quests/teach', { text: '飞沙堰把沙子甩出去，水就清了。' });
  assert.equal(t.body.ok, true, 'teach 失败：' + t.body.reason);
  assert.equal(t.body.move, 'wonder');
  assert.equal(t.body.line, '沙子真的会甩出去吗');
  assert.equal(t.body.close, false);
  assert.equal(t.body.convo.turns.filter((x) => x.who === 'pig').length, 1, '首轮应有 1 句它的话');

  // 请求真的带上了模型通道的三件套：超时、低 reasoning、人设 + 硬规矩
  const call = stub.calls[0];
  assert.equal(call.provider, 'stub');
  assert.equal(call.model, 'stub-1');
  assert.equal(call.reasoningEffort, 'off', '支持 off 就必须用 off（默认 high 会吃光预算）');
  assert.equal(call.maxTokens, 128);
  assert.ok(call.signal && typeof call.signal.aborted === 'boolean', '必须传 AbortSignal.timeout');
  assert.match(call.system, /你不是助手/);
  assert.match(call.system, /绝不给答案/);
  const userPrompt = call.messages[0].content[0].text;
  assert.match(userPrompt, /可引用词/);
  assert.match(userPrompt, /允许的动作/);
  assert.match(userPrompt, /飞沙堰把沙子甩出去/, 'user 里要带他这一轮的原文');

  // 换默认模型：下一次模型调用必须现读（不能在 apply / 模块加载时缓存）
  host.ctx.agentDefaultModel = { currentSelection: () => ({ provider: 'stub-b', model: 'stub-2' }) };
  // 用第二场 teach 验证（turn 0 不会被深夜规则提前收场，一定走模型）
  const t2 = await post('/sharkpig-games/quests/teach', { text: '对，沙子甩到外江了。' });
  assert.equal(t2.body.ok, true, '第二场 teach 失败：' + t2.body.reason);
  assert.equal(stub.calls.length, 2);
  assert.equal(stub.calls[1].provider, 'stub-b', '第二次调用没有现读默认模型');
  assert.equal(stub.calls[1].model, 'stub-2');

  // 对话推进：chat 之后 turns 必增（深夜第 2 轮会按规则收场，那时不调模型）
  const c = await post('/sharkpig-games/quests/chat', { text: '沙子甩到外江，就泄洪了。' });
  assert.equal(c.body.ok, true, 'chat 失败：' + c.body.reason);
  assert.equal(c.body.convo.turns.length, 4, 'chat 后应变成 4 条');
  if (c.body.close) {
    assert.equal(c.body.closeReason, 'sleepy', '深夜第 2 轮应由规则收场');
    assert.equal(stub.calls.length, 2, '收场句不该再调模型');
  } else {
    assert.equal(stub.calls.length, 3);
    assert.equal(c.body.line, '沙子真的会甩出去吗');
  }
});

test('提示词组装：末 4 条 / 允许集合 / 可引用词域 / 旧开场 / 重写原因', () => {
  const history = Array.from({ length: 8 }, (_, i) => ({ who: i % 2 ? 'pig' : 'user', text: '第' + (i + 1) + '句' }));
  const prompt = buildUserPrompt({ questText: '题面都江堰', userText: '沙子', history, allowed: ['probe', 'dumb'], turn: 2 });
  assert.match(prompt, /题面：题面都江堰/);
  assert.match(prompt, /他这一轮说：沙子/);
  // "前几轮"只放末 4 条（省 token / 降延迟）；更早的仍在"可引用词"里
  const historyBlock = prompt.split('前几轮：')[1].split('这是第')[0];
  assert.ok(!historyBlock.includes('第1句') && !historyBlock.includes('第2句')
    && !historyBlock.includes('第3句') && !historyBlock.includes('第4句'), '前几轮只留末 4 条：' + historyBlock);
  assert.ok(historyBlock.includes('第5句') && historyBlock.includes('第8句'), '末 4 条应包含第 5~8 句');
  assert.match(prompt, /可引用词：.*第1句.*第7句/, '可引用词域应是全部回答');
  assert.match(prompt, /允许的动作（只能挑一个）：probe（/);
  assert.match(prompt, /可引用词：.*题面都江堰.*沙子/);
  assert.match(buildSystemPrompt(0), /最长 22 个字/);
  assert.match(buildSystemPrompt(3), /最长 16 个字/);
  assert.match(buildSystemPrompt(0), /别重复你以前说过的比喻/, 'system 要要求换角度');

  // 新建对话时带上的旧开场：要明确说"别用这些开头"，并原样列出
  const withAvoid = buildUserPrompt({
    questText: '题面', userText: '沙子', history: [], allowed: ['probe'], turn: 0,
    avoidOpeners: ['鱼嘴？能吃吗', '沙子真会甩', '鱼嘴？能吃吗'],
  });
  assert.match(withAvoid, /别用这些开头/);
  assert.match(withAvoid, /- 鱼嘴？能吃吗/);
  assert.match(withAvoid, /- 沙子真会甩/);
  // 去重后只列一次
  assert.equal((withAvoid.match(/鱼嘴？能吃吗/g) || []).length, 1, '旧开场应去重');

  const retry = buildUserPrompt({
    questText: '题面', userText: '沙子', history: [], allowed: ['probe'], turn: 0,
    retry: { reason: 'has-fact', line: '沙子有2个' },
  });
  assert.match(retry, /上一句不合格：「沙子有2个」/);
  assert.match(retry, /数字/);
});

test('模型输出解析：先剥 ```json 围栏；不是合法对象返回 null', () => {
  assert.deepEqual(parseJson('{"move":"probe","line":"沙子","teased":false}'), { move: 'probe', line: '沙子', teased: false });
  assert.deepEqual(parseJson('```json\n{"move":"probe","line":"沙子"}\n```'), { move: 'probe', line: '沙子' });
  assert.deepEqual(parseJson('```\n{"move":"probe","line":"沙子"}\n```'), { move: 'probe', line: '沙子' });
  assert.equal(parseJson('沙子'), null);
  assert.equal(parseJson('[1,2]'), null);
  assert.equal(parseJson(''), null);
  assert.equal(parseJson(null), null);
});

test('reasoningEffort：不支持 off 退 low；都不支持才省略并把 maxTokens 抬到 160', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });

  const low = stubLlm([jsonLine('probe', '沙子甩出去了')]);
  host.ctx.llm.resolveModelInfo = async () => ({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } });
  assert.equal((await post('/sharkpig-games/quests/teach', { text: '沙子甩出去了。' })).body.ok, true);
  assert.equal(low.calls.at(-1).reasoningEffort, 'low', '不支持 off 应退 low');
  assert.equal(low.calls.at(-1).maxTokens, 128);

  const none = stubLlm([jsonLine('probe', '沙子甩出去了')]);
  host.ctx.llm.resolveModelInfo = async () => ({ reasoning: { efforts: [{ id: 'high' }] } });
  assert.equal((await post('/sharkpig-games/quests/teach', { text: '沙子甩出去了。' })).body.ok, true);
  assert.equal('reasoningEffort' in none.calls.at(-1), false, '都不支持时不许硬塞 effort');
  assert.equal(none.calls.at(-1).maxTokens, 160);
});

test('开场去重：recentOpeners 截断/去重/末 3 条，新一场 prompt 带上旧开场', async () => {
  // 前面的模型用例已经记过开场：先清空，保证本用例从"没有旧开场"开始
  const clean = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  clean.grow.recentOpeners = [];
  writeFileSync(SAVE_PATH, JSON.stringify(clean, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const long = '沙子真的就这样被甩出去了吗';   // 13 字：存进 recentOpeners 时只留前 12 字
  const opened = long.slice(0, 12);
  const b = '甩出去的真是沙子吗';
  const c = '沙子现在甩到哪儿了';
  const d = '是不是沙子自己跑出去的';
  const stub = stubLlm([
    jsonLine('probe', long),   // 1
    jsonLine('probe', long),   // 2：重复（去重）
    jsonLine('probe', b),      // 3
    jsonLine('probe', c),      // 4
    jsonLine('probe', d),      // 5
  ]);
  const text = '沙子甩出去了。';

  const first = await post('/sharkpig-games/quests/teach', { text });
  assert.equal(first.body.ok, true, 'teach 失败：' + first.body.reason);
  assert.equal(first.body.line, long, '模型原句应照常返回（截断的只是 used-openers 记账）');
  assert.ok(!stub.calls[0].messages[0].content[0].text.includes('别用这些开头'), '第一场没有旧开场可避开');
  let save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.deepEqual(save.grow.recentOpeners, [opened], '第一句开场应截断到 12 字后落盘');

  // 第二场：prompt 必须点名上一场的开场
  await post('/sharkpig-games/quests/teach', { text });
  const prompt2 = stub.calls[1].messages[0].content[0].text;
  assert.match(prompt2, /别用这些开头/);
  assert.ok(prompt2.includes(opened), '第二场没带上第一场的开场：' + prompt2);
  save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.deepEqual(save.grow.recentOpeners, [opened], '重复开场应去重');

  // 再聊三场：只留末 3 条，最旧的被挤掉
  const third = await post('/sharkpig-games/quests/teach', { text });
  const fourth = await post('/sharkpig-games/quests/teach', { text });
  const fifth = await post('/sharkpig-games/quests/teach', { text });
  for (const r of [third, fourth, fifth]) assert.equal(r.body.ok, true, 'teach 失败：' + r.body.reason);

  const prompt5 = stub.calls[4].messages[0].content[0].text;
  assert.ok(prompt5.includes(opened) && prompt5.includes(b) && prompt5.includes(c), '第五场的旧开场应是末 3 条：' + prompt5);
  assert.equal(stub.calls.length, 5);
  save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.deepEqual(save.grow.recentOpeners, [b, c, d], '只该留最近 3 场的开场');
  for (const opener of save.grow.recentOpeners) assert.ok(opener.length <= 12, '开场超过 12 字：' + opener);
});

test('闸门失败 → 回灌原因重写一次：第一次带数字，第二次合格才说出口', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const stub = stubLlm([jsonLine('probe', '沙子有2个'), jsonLine('probe', '沙子甩出去了')]);

  const t = await post('/sharkpig-games/quests/teach', { text: '飞沙堰把沙子甩出去，水就清了。' });
  assert.equal(t.body.ok, true, 'teach 失败：' + t.body.reason);
  assert.equal(t.body.line, '沙子甩出去了', '第二次合格的句子应被采用');
  assert.equal(t.body.move, 'probe');
  assert.equal(t.body.close, false);
  assert.equal(stub.calls.length, 2, '只重写一次');
  const rewrite = stub.calls[1].messages[0].content[0].text;
  assert.match(rewrite, /上一句不合格/);
  assert.match(rewrite, /沙子有2个/, '重写要带上被拦下的原句');
  assert.match(rewrite, /数字/, '重写要带具体原因，而不是"不合格"');
  const pigTurns = t.body.convo.turns.filter((x) => x.who === 'pig');
  assert.equal(pigTurns.length, 1, '被拦下的那句不能进 turns');
  assert.equal(pigTurns[0].text, '沙子甩出去了');
});

test('两次都不过闸门 → closeReason=failed，用收场句包住结局且不出现中间句', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const stub = stubLlm([jsonLine('probe', '沙子有2个'), jsonLine('probe', '沙子有3个')]);

  const t = await post('/sharkpig-games/quests/teach', { text: '飞沙堰把沙子甩出去，水就清了。' });
  assert.equal(t.body.ok, true, '失败也要 ok:true（这是一次正常收场）');
  assert.equal(t.body.close, true);
  assert.equal(t.body.closeReason, 'failed');
  // AI-SADDLE §3/§4 + AI-CHAT §6：failed 也要用 wrap 固定句收场，但不许念任何"中间句"
  assert.equal(t.body.move, 'wrap', 'failed 的收场动作应是 wrap');
  assert.ok(WRAP_LINES.includes(t.body.line), 'failed 的收场句必须是 wrap 变体：' + t.body.line);
  assert.equal(t.body.convo.closeReason, 'failed');
  assert.equal(t.body.convo.turns.length, 2, '用户一句 + 收场一句');
  assert.equal(t.body.convo.turns.at(-1).who, 'pig');
  assert.equal(t.body.convo.turns.at(-1).move, 'wrap');
  assert.match(t.body.debug.chat.reason, /^gate:has-fact->has-fact/, 'debug 要记下两次失败原因：' + t.body.debug.chat.reason);
  assert.equal(stub.calls.length, 2);

  // 被删掉的那 9 个动作的预置句，一句都不许从降级路径冒出来
  const raw = JSON.stringify(t.body.convo);
  for (const preset of ['能再说细一点吗', '那后来呢', '真的假的', '你是不是刚查的百科', '我没太懂', '听起来这一日挺累的', '我饿了…']) {
    assert.ok(!raw.includes(preset), '出现了已删除的预置中间句：' + preset);
  }
  const save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.equal(save.grow.convo.closeReason, 'failed', 'failed 必须落盘');
  assert.equal(save.talks.at(-1).text, '飞沙堰把沙子甩出去，水就清了。', 'talks 只该有用户说过的话');

  // 失败原因还要能在排障台看到，不能只活在响应里
  const dbg = await get('/sharkpig-games/debug/console');
  assert.ok(dbg.events.some((e) => e.kind === 'chat.fail' && /has-fact/.test(JSON.stringify(e.detail))),
    '/debug/console 没有 chat.fail：' + JSON.stringify(dbg.events.slice(-3)));
});

test('模型超时 / 异常 → failed 收场（不抛、不念中间句）', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });

  stubLlm([{ throw: 'TimeoutError' }]);
  const t = await post('/sharkpig-games/quests/teach', { text: '飞沙堰把沙子甩出去，水就清了。' });
  assert.equal(t.body.ok, true, '超时也要正常返回（由服务端收场）');
  assert.equal(t.body.closeReason, 'failed');
  assert.equal(t.body.move, 'wrap');
  assert.ok(WRAP_LINES.includes(t.body.line), '超时也不能说中间句：' + t.body.line);
  assert.equal(t.body.debug.chat.reason, 'model:timeout');
  assert.equal(t.body.convo.turns.length, 2);

  // 流是正常的、终止形态是失败（限流 / 截断）：一样 failed
  stubLlm([{ finish: 'error', code: 'RATE_LIMIT' }]);
  const t2 = await post('/sharkpig-games/quests/teach', { text: '鱼嘴把岷江分成两股。' });
  assert.equal(t2.body.ok, true);
  assert.equal(t2.body.closeReason, 'failed');
  assert.equal(t2.body.debug.chat.reason, 'model:finish:error:RATE_LIMIT');
  assert.equal(t2.body.convo.turns.length, 2);
  assert.ok(WRAP_LINES.includes(t2.body.line));
  // 连续两次收场句不许相同（AI-SADDLE.md §6.6）
  assert.notEqual(t2.body.line, t.body.line, '相邻两次收场句重复了');
});

test('模型给了集合外的动作 → 回落允许集合首位，不重试', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const stub = stubLlm([jsonLine('tease', '沙子甩出去了')]);

  // 用「我累了」固定集合：TIRED = comfort / wrap / probe，首位恒为 comfort，
  // 不受 23:00 后 sleepy 排最前的影响（否则这条测试会随时间变红）。
  const t = await post('/sharkpig-games/quests/teach', { text: '我累了，沙子甩出去了。' });
  assert.equal(t.body.ok, true, 'teach 失败：' + t.body.reason);
  assert.equal(t.body.move, 'comfort', '越界动作必须回落集合首位 comfort');
  assert.equal(t.body.line, '沙子甩出去了');
  assert.equal(t.body.close, false, '回落成 comfort 就不该收场');
  assert.equal(stub.calls.length, 1, '越界是校验问题，不重试');
  assert.equal(t.body.convo.turns.at(-1).move, 'comfort');
});

test('同一时刻只允许一场对话：并发第二个 teach 直接 chat-busy，不并发调模型', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  // 慢桩：第一场在 await 模型时，第二个请求必须被 in-flight 闸挡在门外
  const stub = stubLlm([{ text: jsonLine('probe', '沙子甩出去了'), delay: 300 }]);

  const first = post('/sharkpig-games/quests/teach', { text: '沙子甩出去了。' });
  await sleep(60);
  const second = await post('/sharkpig-games/quests/teach', { text: '沙子甩到哪儿了。' });
  assert.equal(second.body.ok, false, '并发第二场不该被受理');
  assert.equal(second.body.reason, 'chat-busy');
  assert.equal(stub.calls.length, 1, '第二个请求不许并发调模型');

  const done = await first;
  assert.equal(done.body.ok, true, '第一场失败：' + done.body.reason);
  assert.equal(done.body.line, '沙子甩出去了');

  // finally 必须释放闸：收场请求还能进来
  const stop = await post('/sharkpig-games/quests/chat', { close: true });
  assert.equal(stop.body.ok, true, 'in-flight 标记没有释放：' + stop.body.reason);
  assert.equal(stop.body.closeReason, 'user-stop');
});

test('领取：错误码、连点只发一次、全勤只发一张票', async () => {
  const unknown = await post('/sharkpig-games/quests/claim', { id: '__spg_nope__' });
  assert.equal(unknown.body.ok, false);
  assert.equal(unknown.body.reason, 'quest-unknown');

  // 注入三张已达成未领取的纸条：便于精确验证幂等与全勤
  const now = Date.now();
  const today = localDay();
  const mk = (id, reward, goal) => ({
    id, dim: id === 'q_round1' ? 'focus' : 'body', text: id, reward,
    need: 1, prog: 1, doneAt: now, claimedAt: 0, meta: {}, goal,
  });
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.quests = {
    day: today,
    list: [
      mk('q_feed', 'common', { kind: 'counter', on: 'feed', need: 1 }),
      mk('q_greet', 'common', { kind: 'counter', on: 'pet.click', need: 1 }),
      mk('q_round1', 'rare', { kind: 'counter', on: 'focus.complete', need: 1 }),
    ],
    allDoneAt: 0, streakAll: 0, carriedAt: 0, history: [], lastSeen: {},
  };
  j.inventory = {};
  j.unlocked = {};
  j.rewardHistory = [];
  j.lastReward = null;
  j.canteen.tokens = 0;
  j.canteen.issued = { day: today, slots: ['12:00', '17:30'] };
  j.talks = [];
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);

  const s0 = await get('/sharkpig-games/state');
  assert.equal(s0.quests.claimable, 3, '注入的三张应全部可领');

  const c1 = await post('/sharkpig-games/quests/claim', { id: 'q_feed' });
  assert.equal(c1.body.ok, true, '领取失败：' + c1.body.reason);
  assert.ok(c1.body.got && c1.body.got.type, '没返回 got');
  const c2 = await post('/sharkpig-games/quests/claim', { id: 'q_feed' });
  const c3 = await post('/sharkpig-games/quests/claim', { id: 'q_feed' });
  assert.equal(c2.body.reason, 'quest-claimed');
  assert.equal(c3.body.reason, 'quest-claimed');
  const key = c1.body.got.key;
  const s1 = await get('/sharkpig-games/state');
  assert.equal(s1.inventory[key], 1, '连点三次只该进背包一份：' + JSON.stringify(s1.inventory));

  const g2 = await post('/sharkpig-games/quests/claim', { id: 'q_greet' });
  assert.equal(g2.body.ok, true);
  const last = await post('/sharkpig-games/quests/claim', { id: 'q_round1' });
  assert.equal(last.body.ok, true);
  assert.ok(last.body.bonus && last.body.bonus.type === 'ticket', '全勤奖没发：' + JSON.stringify(last.body.bonus));
  const s2 = await get('/sharkpig-games/state');
  assert.equal(s2.quests.allDone, true);
  assert.equal(s2.quests.streakAll, 1);
  assert.equal(s2.canteen.meal.tokens, 1, '全勤只该发一张票');

  // 非 teach 的纸条不能走讲述入口
  const wrong = await post('/sharkpig-games/quests/teach', { id: 'q_feed', text: '这段讲解够十个字了吗' });
  assert.equal(wrong.body.ok, false);
  assert.equal(wrong.body.reason, 'quest-wrong-kind');
});

test('跨天：结算前一日 → 自动补发 → 重抽当日三张', async () => {
  const today = localDay();
  const y = localDay(new Date(Date.now() - 86400000));
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.quests = {
    day: y,
    list: [
      // 末日型：前一日 23:00–24:00 没有 app.open → 跨天结算时达成
      { id: 'q_sleep_early', dim: 'rhythm', text: 'q_sleep_early', reward: 'rare', need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'absence', of: 'app.open', from: '23:00', to: '24:00' } },
      // 派生型：前一日没吃午饭 → 窗口已过但没达成，静默过期
      { id: 'q_lunch', dim: 'rhythm', text: 'q_lunch', reward: 'rare', need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'derived', rule: 'lunch' } },
      // 增量型：前一日已完成未领取 → carryOver 自动补发
      { id: 'q_round1', dim: 'focus', text: 'q_round1', reward: 'rare', need: 1, prog: 1, doneAt: Date.now() - 3600000, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'focus.complete', need: 1 } },
    ],
    allDoneAt: 0, streakAll: 1, carriedAt: 0, history: [], lastSeen: {},
  };
  j.events = [];
  j.days = {};
  j.inventory = {};
  j.unlocked = {};
  j.rewardHistory = [];
  j.talks = [];
  j.canteen.tokens = 0;
  j.canteen.issued = { day: today, slots: ['12:00', '17:30'] };
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);

  // 跨天由下一拍 tick 触发（不等事件）
  await sleep(1600);
  const s = await get('/sharkpig-games/state');
  assert.equal(s.quests.day, today, '跨天后没有重抽：' + s.quests.day);
  assert.equal(s.quests.list.length, 3, '当日三张不齐：' + JSON.stringify(s.quests.list.map((q) => q.id)));

  const save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  const h = (save.quests.history || []).find((x) => x.day === y);
  assert.ok(h, '前一日 history 没记：' + JSON.stringify(save.quests.history));
  assert.equal(h.done, 2, '前一日应达成两张（末日型 + 已完成）：' + JSON.stringify(h));
  assert.equal(h.total, 3);
  assert.ok(Number(save.quests.carriedAt) > 0, '已达成未领取的没有自动补发');
  assert.equal(save.quests.streakAll, 0, '前一日没全勤，连续天数应断');
  assert.ok(save.days && save.days[y], '前一日日聚合没有落盘');
  assert.ok(Object.keys(save.inventory || {}).length >= 1, '自动补发没有发奖');
});

test('时间闸门：宿主时钟在周三时，跨天抽签不会给出只在周末可抽的 q_weekend', async () => {
  // 选一个“已经过去的周三”，这样恢复真实时钟后 quests.day 不会落到未来（时间回拨会挡住重抽）
  const now = new Date();
  const back = (now.getDay() - 3 + 7) % 7 || 7;
  const wed = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 15, 0, 0, 0);
  const prev = new Date(wed.getFullYear(), wed.getMonth(), wed.getDate() - 1);
  assert.equal(wed.getDay(), 3, '测试自身失效：构造的不是周三');

  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.quests = {
    day: localDay(prev),
    list: [
      { id: 'q_feed', dim: 'body', text: 'q_feed', reward: 'common', need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'feed', need: 1 } },
      { id: 'q_greet', dim: 'rhythm', text: 'q_greet', reward: 'common', need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'pet.click', need: 1 } },
      { id: 'q_round1', dim: 'focus', text: 'q_round1', reward: 'rare', need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'focus.complete', need: 1 } },
    ],
    allDoneAt: 0, streakAll: 0, carriedAt: 0, history: [], lastSeen: {},
  };
  j.events = [];
  j.days = {};
  j.inventory = {};
  j.rewardHistory = [];
  j.talks = [];
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');

  const realNow = Date.now;
  Date.now = () => wed.getTime();
  try {
    assert.equal((await post('/sharkpig-games/reload')).status, 200);
    // presence 会走 questEvent → ensureQuestDay，比等下一拍 tick 更确定（也不用把假时钟撑过 1.6 秒）
    const r = await fetch(host.url + '/sharkpig-games/presence', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hidden=false&awayMs=0',
    });
    assert.equal(r.status, 200);

    const s = await get('/sharkpig-games/state');
    assert.equal(s.quests.day, localDay(wed), '周三跨天没按本地日期重抽：' + s.quests.day);
    assert.equal(s.quests.list.length, 3, '周三仍应抽满三张：' + JSON.stringify(s.quests.list.map((q) => q.id)));
    // 周末题只在周六/周日可抽；周三抽到它就是“抽到也做不了”
    assert.ok(!s.quests.list.some((q) => q.id === 'q_weekend'), '周三抽到了 q_weekend');
    // 15:00 抽签：上午题也不该出现（时间闸门在宿主侧真的传了 at）
    assert.ok(!s.quests.list.some((q) => q.id === 'q_am'), '周三 15:00 抽到了 q_am');
    assert.ok(s.quests.list.some((q) => q.dim === 'rhythm'), 'rhythm 位不应被时间闸门抽空');
  } finally {
    Date.now = realNow;
  }

  // 恢复真实时钟后让下一拍把 quests.day 推回今天，避免给后续用例留下“过去的一天”
  await sleep(1600);
  const after = await get('/sharkpig-games/state');
  assert.equal(after.quests.day, localDay(), '恢复时钟后没有回到今天：' + after.quests.day);
});

test('presence：离席达成 away3 后立刻可领（派生型 doneAt 不能等下一个事件）', async () => {
  const today = localDay();
  const now = Date.now();
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.quests = {
    day: today,
    list: [
      // 派生型：读 days[today].awayGaps ≥ 3；它没有增量事件，必须靠 presence 后重算 doneAt
      { id: 'q_water', dim: 'rhythm', text: 'q_water', reward: 'common', need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'derived', rule: 'away3' } },
      { id: 'q_round1', dim: 'focus', text: 'q_round1', reward: 'rare', need: 1, prog: 1, doneAt: now, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'focus.complete', need: 1 } },
      { id: 'q_feed', dim: 'body', text: 'q_feed', reward: 'common', need: 1, prog: 1, doneAt: now, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'feed', need: 1 } },
    ],
    allDoneAt: 0, streakAll: 0, carriedAt: 0, history: [], lastSeen: {},
  };
  j.events = [];
  j.days = {};
  j.inventory = {};
  j.unlocked = {};
  j.rewardHistory = [];
  j.talks = [];
  j.canteen.tokens = 0;
  j.canteen.issued = { day: today, slots: ['12:00', '17:30'] };
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);

  const send = (body) => fetch(host.url + '/sharkpig-games/presence', {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body,
  });
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await send('hidden=true')).status, 200);
    assert.equal((await send('hidden=false&awayMs=660000')).status, 200);
  }

  const s = await get('/sharkpig-games/state');
  const water = s.quests.list.find((q) => q.id === 'q_water');
  assert.ok(water, 'q_water 不在当前三张里');
  assert.equal(water.done, true, 'awayGaps 已够 3 段，投影仍判未完成');
  const r = await post('/sharkpig-games/quests/claim', { id: 'q_water' });
  assert.equal(r.body.ok, true, '派生型已完成却领不到：' + r.body.reason);
});

test('没有 ctx.llm → grow 闸门关闭，当天抽不到长本事（也不消耗周配额）', async () => {
  const today = localDay();
  const y = localDay(new Date(Date.now() - 86400000));
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  const mk = (id, goal) => ({
    id, dim: id === 'q_round1' ? 'focus' : 'body', text: id, reward: 'common',
    need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal,
  });
  j.quests = {
    day: y,
    list: [
      mk('q_feed', { kind: 'counter', on: 'feed', need: 1 }),
      mk('q_greet', { kind: 'counter', on: 'pet.click', need: 1 }),
      mk('q_round1', { kind: 'counter', on: 'focus.complete', need: 1 }),
    ],
    allDoneAt: 0, streakAll: 0, carriedAt: 0, history: [], lastSeen: {},
  };
  j.grow = {
    ...(j.grow || {}),
    weekKey: '', weekCount: 0, recentQuestionIds: [],
    skipCount: 0, pausedUntil: 0, convo: null,
  };
  j.events = [];
  j.days = {};
  j.inventory = {};
  j.unlocked = {};
  j.rewardHistory = [];
  j.talks = [];
  j.canteen.tokens = 0;
  j.canteen.issued = { day: today, slots: ['12:00', '17:30'] };
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');

  // 拔掉模型：available(ctx) 必须为 false，grow 闸门直接关
  unplugLlm();
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await sleep(1600);

  const s = await get('/sharkpig-games/state');
  assert.equal(s.quests.list.length, 3, '当日仍该有三张纸条');
  assert.equal(s.quests.list.some((q) => q.dim === 'grow'), false,
    '没有模型却出了长本事：' + JSON.stringify(s.quests.list.map((q) => ({ id: q.id, dim: q.dim }))));
  const save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.equal(Number(save.grow.weekCount) || 0, 0, '没模型不该消耗本周配额');
  assert.equal((save.grow.recentQuestionIds || []).length, 0, '没模型不该推进题目去重');
});

test('grow：跨天后第三张可以是长本事，走完 teach → chat → close → done → claim', async () => {
  // 装了桩模型才允许出长本事；必须在 reload 之前装好（跨天抽签由 tick 触发）
  stubLlm([jsonLine('wonder', '天有三层颜色')]);
  const today = localDay();
  const y = localDay(new Date(Date.now() - 86400000));
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  const mk = (id, goal) => ({
    id, dim: id === 'q_round1' ? 'focus' : 'body', text: id, reward: 'common',
    need: 1, prog: 0, doneAt: 0, claimedAt: 0, meta: {}, goal,
  });
  j.quests = {
    day: y,
    list: [
      mk('q_feed', { kind: 'counter', on: 'feed', need: 1 }),
      mk('q_greet', { kind: 'counter', on: 'pet.click', need: 1 }),
      mk('q_round1', { kind: 'counter', on: 'focus.complete', need: 1 }),
    ],
    allDoneAt: 0, streakAll: 0, carriedAt: 0, history: [], lastSeen: {},
  };
  // 清掉周计数和题目历史，让下一次跨天抽签允许 grow
  j.grow = {
    ...(j.grow || {}),
    weekKey: '', weekCount: 0, recentQuestionIds: [],
    skipCount: 0, pausedUntil: 0, convo: null,
  };
  j.events = [];
  j.days = {};
  j.inventory = {};
  j.unlocked = {};
  j.rewardHistory = [];
  j.talks = [];
  j.canteen.tokens = 0;
  j.canteen.issued = { day: today, slots: ['12:00', '17:30'] };
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);

  // 跨天抽签由 tick 触发；grow 允许时第三张应为长本事
  await sleep(1600);
  const s = await get('/sharkpig-games/state');
  const grow = s.quests.list.find((q) => q.dim === 'grow');
  assert.ok(grow, '跨天后没有抽到 grow：' + JSON.stringify(s.quests.list.map((q) => ({ id: q.id, dim: q.dim }))));
  assert.equal(grow.needs, 'text', 'grow 的 needs 必须是 text');
  // 长本事不写 how：没有判定条件可写，按钮（foot「讲讲看 ›」）已说明下一步。
  assert.equal(grow.how, '', 'grow 的 how 应为空');
  assert.equal(grow.where, 'none', 'grow 的 where 不对');
  assert.equal(grow.doneLine, '我记下了，讲得挺好', 'grow 的 doneLine 不对');
  assert.equal(typeof grow.text, 'string');
  assert.ok(grow.text.length > 0, 'grow 题面为空');
  assert.equal(grow.reward && grow.reward.kind, 'knowledge', 'grow 奖励应是 knowledge');
  assert.equal(grow.done, false);

  const saveAfterRoll = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.equal(saveAfterRoll.grow.weekCount, 1, '抽到 grow 后本周计数应 +1');
  assert.equal(saveAfterRoll.grow.recentQuestionIds.length, 1, '题目 id 应推进 recentQuestionIds');

  // teach → chat(close) → done
  const teach = await post('/sharkpig-games/quests/teach', {
    id: grow.id,
    text: '窗外的天有三层颜色，最上面最浅，下面是灰蓝，靠近楼顶的地方带一点橘。',
  });
  assert.equal(teach.body.ok, true, 'grow teach 失败：' + teach.body.reason);
  assert.equal(teach.body.convo.questId, grow.id);
  assert.equal(teach.body.convo.turns.length, 2);

  const stop = await post('/sharkpig-games/quests/chat', { close: true });
  assert.equal(stop.body.ok, true);
  assert.equal(stop.body.closeReason, 'user-stop');
  assert.equal(stop.body.convo.closeReason, 'user-stop');

  const afterClose = await get('/sharkpig-games/state');
  const done = afterClose.quests.list.find((q) => q.id === grow.id);
  assert.equal(done.done, true, '收场后 grow 纸条没有标 done');
  assert.ok(afterClose.quests.claimable >= 1, '收场后 grow 应可领');

  // claim：knowledge 只记账，不进背包
  const invBefore = JSON.stringify(afterClose.inventory);
  const claim = await post('/sharkpig-games/quests/claim', { id: grow.id });
  assert.equal(claim.body.ok, true, 'grow 领取失败：' + claim.body.reason);
  assert.equal(claim.body.got && claim.body.got.type, 'knowledge');
  const afterClaim = await get('/sharkpig-games/state');
  const claimed = afterClaim.quests.list.find((q) => q.id === grow.id);
  assert.equal(claimed.claimed, true);
  assert.equal(JSON.stringify(afterClaim.inventory), invBefore, 'knowledge 不该发食材');

  const finalSave = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.ok(Array.isArray(finalSave.talks) && finalSave.talks.length >= 1, 'grow 收场没有写 talks');
  assert.ok(finalSave.grow.convo && finalSave.grow.convo.closeReason === 'user-stop');
});

test('存档消毒：recentOpeners 非数组/超长/重复 → 数组、≤12 字、去重、末 3 条', async () => {
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.grow.recentOpeners = ['一二三四五六七八九十十一十二', 'b', 'b', 'c', 'd'];   // 13 字 + 重复 + 5 条
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  // 触发一次落盘（/grant 会 persist），读回被 sanitizeFields 消毒后的值
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const save = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.deepEqual(save.grow.recentOpeners, ['b', 'c', 'd'], '超长截断/去重/末 3 条失败');
  for (const opener of save.grow.recentOpeners) assert.ok(opener.length <= 12);

  // 坏形状（字符串）收敛成 []，不许让宿主崩
  j.grow.recentOpeners = 'not-an-array';
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  const save2 = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.deepEqual(save2.grow.recentOpeners, []);
});

// ---------------------------------------------------------------- 日记（WP11）
// 日记写的是「已经过完的日子」：下面所有 day 都是"昨天或更早"，用真实的本地日算偏移，
// 不硬编码日期，换台机器/隔天跑结论都一样。
const daysAgo = (n) => localDay(new Date(Date.now() + n * 86400000));
/** 某天本地 HH:MM 的时间戳（'YYYY-MM-DDTHH:MM:SS' 不带时区 = 本地时间）。 */
const clockAt = (day, hh, mm) => new Date(day + 'T' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ':00').getTime();

/**
 * 直接改存档给某一天塞事实，再让宿主重读（和上面委托测试同一套手法）。
 * `diary` 用来把当天的历史条目清空/指定，保证「相邻两天风格」这类断言不被别的用例污染。
 */
async function seedDiaryDay(day, dayRecord, diary = []) {
  return seedDiary({ [day]: dayRecord }, diary);
}

/** 一次塞多天（写多日模拟/前后补写时用），并把 diary 重置成给定值。 */
async function seedDiary(days, diary = []) {
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.days = { ...(j.days || {}), ...days };
  j.diary = diary;
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
}

/** 一条主编稿（只要 ai 段，方便断言风格；内容本身不参与风格判定） */
const diaryDraft = (style) => JSON.stringify({
  write: true,
  style,
  blocks: [{ t: 'ai', text: '我坐了一会儿。' }],
});

/** 有专注的一天：3 轮 / 75 分钟 / 09:05 来 10:05 走 */
const focusDay = (day) => ({
  rounds: 3, focusSec: 4500, opens: 2,
  firstAt: clockAt(day, 9, 5), lastAt: clockAt(day, 10, 5),
});

test('日记主编：正常出稿 → 条目落盘、/state.diary.entries 出现（source=ai）', async () => {
  const day = daysAgo(-1);
  await seedDiaryDay(day, focusDay(day));
  const stub = stubLlm([JSON.stringify({
    write: true,
    style: 'log',
    blocks: [
      { t: 'ai', text: '上午你来过，坐了一会儿。' },
      { t: 'tpl', id: 'log_rounds' },
      { t: 'ai', text: '走的时候没说话。' },
    ],
  })]);

  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.body.ok, true, 'compose 失败：' + r.body.reason);
  const entry = r.body.entry;
  assert.equal(entry.day, day);
  assert.equal(entry.style, 'log');
  assert.equal(entry.source, 'ai');
  assert.match(entry.text, /3 轮/, '模板段没把事实填进去：' + entry.text);
  assert.match(entry.text, /上午你来过/, 'ai 段丢了：' + entry.text);
  assert.ok(entry.at > 0, '落盘条目要带生成时刻');
  // 契约冻结：对外只有这五个字段（blocks 只留在存档里排障）
  assert.equal(Object.keys(entry).sort().join(','), 'at,day,source,style,text');

  const s = await get('/sharkpig-games/state');
  assert.equal(s.diary.today, localDay());
  const got = s.diary.entries.find((e) => e.day === day);
  assert.ok(got, '/state.diary.entries 里没有这一天');
  assert.equal(got.text, entry.text);
  assert.equal(got.style, 'log');

  // 存档里连 blocks 一起留（排障用），且真的写过盘
  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary.find((e) => e.day === day);
  assert.ok(stored, '存档里没有日记条目');
  assert.ok(Array.isArray(stored.blocks) && stored.blocks.length === 3);
  assert.equal(stored.blocks[1].t, 'tpl');
  assert.equal(stored.blocks[1].id, 'log_rounds');

  // 提示词真的带上了事实、模板名单、风格与配比、硬规矩
  const call = stub.calls[0];
  assert.equal(call.provider, 'stub');
  assert.ok(call.signal && typeof call.signal.aborted === 'boolean', '必须传 AbortSignal.timeout');
  const prompt = call.messages[0].content[0].text;
  assert.match(prompt, /当日事实/);
  assert.match(prompt, /"rounds": 3/);
  assert.match(prompt, /log_rounds/);
  // 只给当天配得上的模板 id：这一天 0 条委托，sleepy_quest 不该出现在名单里
  // （实测过它会诱导主编写出"委托做了 0 条"这种正确但荒唐的句子）
  assert.equal(prompt.includes('sleepy_quest'), false, '名单里混进了 when(facts) 不成立的模板');
  assert.match(prompt, /最近几天用过的风格（前后相邻两天都算，一条都不许重复）/);
  assert.match(prompt, /前两条日记的第一句/);
  // 提示词和闸门必须说同一句话：不许再出现"最近两条"这种会低估禁令的措辞
  assert.equal(/最近两条/.test(prompt), false, '提示词还在说"最近两条"：' + prompt);
  assert.equal(/最近两条/.test(call.system), false, '系统提示词还在说"最近两条"：' + call.system);
  assert.match(call.system, /ai 段里不许出现任何数字/);
  assert.match(call.system, /style 只能从「风格」名单里选/);
});

test('日记闸门：失败 → 带准确原因回灌，重写一次就通过（模型调用两次）', async () => {
  const day = daysAgo(-2);
  await seedDiaryDay(day, focusDay(day));
  const stub = stubLlm([
    // 第一稿：facts 里是 3 轮，它写「四轮」→ 数字闸门拦；style 故意和重写稿不同
    JSON.stringify({ write: true, style: 'log', blocks: [{ t: 'ai', text: '今天四轮。' }] }),
    JSON.stringify({ write: true, style: 'soft', blocks: [{ t: 'ai', text: '我就这样过了一天。' }] }),
  ]);

  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.body.ok, true, '重写后应该通过：' + r.body.reason);
  assert.equal(r.body.entry.source, 'ai');
  assert.equal(r.body.entry.text, '我就这样过了一天。');
  // 落盘 style 必须取**最后通过闸门的那一稿**（soft），不是首稿（log）
  assert.equal(r.body.entry.style, 'soft', '落盘 style 取了首稿/默认值：' + r.body.entry.style);
  assert.equal(stub.calls.length, 2, '闸门失败必须且只能重写一次');
  const retryPrompt = stub.calls[1].messages[0].content[0].text;
  assert.match(retryPrompt, /上一稿被打回/);
  assert.match(retryPrompt, /number-not-in-facts:4/, '重写请求没把具体原因回灌给主编');

  // 响应、/state、存档三处 style 必须与最终 draft 一致
  const s = await get('/sharkpig-games/state');
  assert.equal(s.diary.entries.find((e) => e.day === day).style, 'soft');
  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary.find((e) => e.day === day);
  assert.equal(stored.style, 'soft');
  assert.equal(stored.text, r.body.entry.text);
});

test('日记降级：两次都不过 → 模板条目（source=template），不是空页也不是报错', async () => {
  const day = daysAgo(-3);
  await seedDiaryDay(day, focusDay(day));
  // 桩只剩一项时，后续调用都复用它：两次都会撞「下次加油」的禁词闸门
  const stub = stubLlm([JSON.stringify({ write: true, style: 'log', blocks: [{ t: 'ai', text: '下次加油。' }] })]);

  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.body.ok, true, '降级不是失败：' + r.body.reason);
  assert.equal(r.body.entry.source, 'template');
  assert.equal(r.body.entry.style, 'log', '降级也该挑一个当天写得出的风格');
  assert.match(r.body.entry.text, /3 轮/, '模板也没拿到事实：' + r.body.entry.text);
  assert.equal(stub.calls.length, 2, '只许重写一次，第二次不过就降级');

  // 落盘的是模板条目（幂等基础上不会再改）
  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary.find((e) => e.day === day);
  assert.equal(stored.source, 'template');
});

test('日记降级：没有 ctx.llm → 直接走模板，不调模型也不报错', async () => {
  unplugLlm();
  const day = daysAgo(-4);
  await seedDiaryDay(day, { ...focusDay(day), rounds: 2, focusSec: 3000 });
  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.body.ok, true, '没模型不是失败：' + r.body.reason);
  assert.equal(r.body.entry.source, 'template');
  assert.equal(r.body.entry.style, 'log');
  assert.match(r.body.entry.text, /2 轮/);
});

test('日记幂等：同一天连调两次 → 同一条，模型只被调用一次（不重掷骰子）', async () => {
  const day = daysAgo(-5);
  await seedDiaryDay(day, { rounds: 1, focusSec: 1500, abandons: 1, firstAt: clockAt(day, 9, 5), lastAt: clockAt(day, 9, 30) });
  const stub = stubLlm([JSON.stringify({ write: true, style: 'one', blocks: [{ t: 'ai', text: '我来过，又走了。' }] })]);

  const first = await post('/sharkpig-games/diary/compose', { day });
  const second = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(first.body.ok, true, '第一次失败：' + first.body.reason);
  assert.equal(second.body.ok, true);
  assert.deepEqual(second.body.entry, first.body.entry, '第二次返回了另一条（重掷骰子）');
  assert.equal(stub.calls.length, 1, '幂等日不该再调模型');
  const s = await get('/sharkpig-games/state');
  assert.equal(s.diary.entries.filter((e) => e.day === day).length, 1, '同一天出现了两条');
});

test('日记日期闸门：future-day / bad-day 一律拒绝，不调模型也不落条目', async () => {
  const stub = stubLlm([JSON.stringify({ write: true, style: 'one', blocks: [{ t: 'ai', text: '假的。' }] })]);
  const before = (await get('/sharkpig-games/state')).diary.entries.length;

  const future = await post('/sharkpig-games/diary/compose', { day: '2999-12-31' });
  assert.equal(future.body.ok, false);
  assert.equal(future.body.reason, 'future-day');

  // 今天还没过完，同样不许写（契约：entries 里永远只有 day < 今天）
  const today = await post('/sharkpig-games/diary/compose', { day: localDay() });
  assert.equal(today.body.ok, false);
  assert.equal(today.body.reason, 'future-day');

  for (const bad of ['2026-1-1', '2026-02-30', 'oops', '', '2026-12-01x', null]) {
    const r = await post('/sharkpig-games/diary/compose', { day: bad });
    assert.equal(r.body.ok, false, 'bad-day 没拦住：' + String(bad));
    assert.equal(r.body.reason, 'bad-day', 'bad-day 原因不对：' + String(bad) + ' → ' + r.body.reason);
  }
  // 非对象 body → 400（沿用全局 readJsonBody 契约）
  const raw = await fetch(host.url + '/sharkpig-games/diary/compose', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: 'null',
  });
  assert.equal(raw.status, 400);

  assert.equal(stub.calls.length, 0, '被拒的请求不该调模型');
  const after = (await get('/sharkpig-games/state')).diary.entries.length;
  assert.equal(after, before, '被拒的请求不该落条目');
});

test('日记：这一天没有任何事实 → no-facts，不落条目、不调模型', async () => {
  const day = daysAgo(-6);
  await seedDiaryDay(day, {});   // 日记录空、事件流里也没有这一天
  const stub = stubLlm([JSON.stringify({ write: true, style: 'one', blocks: [{ t: 'ai', text: '不该写到。' }] })]);
  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.body.ok, false);
  assert.equal(r.body.reason, 'no-facts');
  assert.equal(stub.calls.length, 0, '没事实就别调模型');
  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary || [];
  assert.equal(stored.some((e) => e.day === day), false, '没事实的日子不该落空页条目');
});

test('日记落盘：存档消毒 —— 收敛为数组、字段合法、一天一条、只留末尾 30 条', async () => {
  // ① 非数组：读档时收敛成 []
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.diary = 'not-an-array';
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  assert.deepEqual(JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary, []);

  // ② 35 天脏数据：非法 style/source、坏日期、重复日、null 条目
  const dirty = [];
  for (let i = 1; i <= 35; i++) {
    dirty.push({
      day: daysAgo(-i),
      style: i % 3 === 0 ? 'bogus' : 'log',
      source: i % 2 ? 'ai' : 'weird',
      text: '第 ' + i + ' 天',
      at: i,
      blocks: i === 1 ? [{ t: 'ai', text: '第一段' }, { t: 'tpl', id: 'log_rounds', slots: { rounds: 3 } }, 'junk'] : [],
    });
  }
  // 同一天两条 → 后来的覆盖先前的
  dirty.push({ day: daysAgo(-1), style: 'one', source: 'template', text: '重复的一天', at: 2, blocks: [] });
  dirty.push({ day: '不是日期', style: 'log', source: 'ai', text: 'x', at: 1 });
  dirty.push(null);
  const j2 = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j2.diary = dirty;
  writeFileSync(SAVE_PATH, JSON.stringify(j2, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });

  const kept = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary;
  assert.ok(Array.isArray(kept));
  assert.equal(kept.length, 30, '只该留末尾 30 条，实际 ' + kept.length);
  for (const e of kept) {
    assert.match(e.day, /^\d{4}-\d{2}-\d{2}$/, '坏日期没被丢掉');
    assert.ok(['log', 'lyric', 'one', 'soft', 'self', 'grumpy', 'sleepy', 'dream', 'none'].includes(e.style), 'style 没消毒：' + e.style);
    assert.ok(['ai', 'template'].includes(e.source), 'source 没消毒：' + e.source);
    assert.equal(typeof e.text, 'string');
  }
  // 升序、末尾是最近的一天
  const days = kept.map((e) => e.day);
  assert.deepEqual([...days].sort(), days, '必须按 day 升序');
  assert.equal(days[days.length - 1], daysAgo(-1));
  // 同一天只留一条，且留的是后来的那条
  assert.equal(kept.filter((e) => e.day === daysAgo(-1)).length, 1);
  assert.equal(kept.find((e) => e.day === daysAgo(-1)).text, '重复的一天');

  // /state.diary 投影：只有 day < today 的条目、升序、字段还是契约那五个
  const s = await get('/sharkpig-games/state');
  const view = s.diary.entries;
  assert.ok(view.length <= 30);
  for (const e of view) {
    assert.ok(e.day < s.diary.today, '投影里出现了今天/未来的条目：' + e.day);
    assert.equal(Object.keys(e).sort().join(','), 'at,day,source,style,text');
  }
  assert.deepEqual(view.map((e) => e.day), [...view.map((e) => e.day)].sort());
});

test('日记落盘：none 带正文是历史脏值 → style 落 log、正文不动；真空页仍是 none', async () => {
  const dirtyDay = daysAgo(-10);
  const emptyDay = daysAgo(-11);
  const badDay = daysAgo(-12);
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.diary = [
    { day: dirtyDay, style: 'none', source: 'ai', text: '我还是写了点东西。', at: 1, blocks: [{ t: 'ai', text: '我还是写了点东西。' }] },
    { day: emptyDay, style: 'none', source: 'ai', text: '', at: 2, blocks: [] },
    { day: badDay, style: 'bogus', source: 'ai', text: '标签坏了但正文还在。', at: 3, blocks: [] },
  ];
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });

  const kept = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary;
  const fixed = kept.find((e) => e.day === dirtyDay);
  assert.ok(fixed, '脏条目被整条丢了（正文不能丢）');
  assert.equal(fixed.style, 'log', 'none 带正文必须修成 log');
  assert.equal(fixed.text, '我还是写了点东西。', '只修标签，不许动正文');
  assert.deepEqual(fixed.blocks, [{ t: 'ai', text: '我还是写了点东西。' }], 'blocks 也要原样保留');

  const blank = kept.find((e) => e.day === emptyDay);
  assert.equal(blank.style, 'none', '真空页仍然是 none');
  assert.equal(blank.text, '');

  const bad = kept.find((e) => e.day === badDay);
  assert.equal(bad.style, 'log', '非法 style 但有正文 → log');
  assert.equal(bad.text, '标签坏了但正文还在。');
});

test('日记风格：从后往前补写也守「相邻两天不许同风格」（D+1 已经写过也算）', async () => {
  const later = daysAgo(-1);   // 12-01
  const earlier = daysAgo(-2); // 11-30
  await seedDiary({ [later]: focusDay(later), [earlier]: focusDay(earlier) }, []);

  // ① 先写 12-01：没有邻居，sleepy 通过
  stubLlm([diaryDraft('sleepy')]);
  const first = await post('/sharkpig-games/diary/compose', { day: later });
  assert.equal(first.body.ok, true, '先写 12-01 失败：' + first.body.reason);
  assert.equal(first.body.entry.style, 'sleepy');

  // ② 再往回补 11-30：它看不到"前一天"，但 12-01 是它的 D+1，必须算邻居。
  //    桩第一稿仍然给 sleepy → 必须被 style-repeat 拦下并重写。
  const stub = stubLlm([diaryDraft('sleepy'), diaryDraft('one')]);
  const second = await post('/sharkpig-games/diary/compose', { day: earlier });
  assert.equal(second.body.ok, true, '补写 11-30 失败：' + second.body.reason);
  assert.notEqual(second.body.entry.style, 'sleepy', 'D+1 已经是 sleepy，又写了一条 sleepy');
  assert.equal(second.body.entry.source, 'ai');
  assert.equal(stub.calls.length, 2, '必须被闸门拦一次再重写');
  assert.match(stub.calls[1].messages[0].content[0].text, /style-repeat:sleepy/, '重写请求没回灌 D+1 的风格');

  // 落盘与投影：两条，风格不同
  const s = await get('/sharkpig-games/state');
  assert.deepEqual(s.diary.entries.map((e) => e.day), [earlier, later]);
  assert.notEqual(s.diary.entries[0].style, s.diary.entries[1].style);
});

test('日记风格：正着补写（先早后晚）同样守相邻两天', async () => {
  const earlier = daysAgo(-3);
  const later = daysAgo(-2);
  await seedDiary({ [earlier]: focusDay(earlier), [later]: focusDay(later) }, []);

  stubLlm([diaryDraft('grumpy')]);
  const first = await post('/sharkpig-games/diary/compose', { day: earlier });
  assert.equal(first.body.ok, true, '先写 11-29 失败：' + first.body.reason);
  assert.equal(first.body.entry.style, 'grumpy');

  // 第二天写 later（= earlier 的 D+1）：桩第一稿故意抄 D-1 的 grumpy → 必须被拦下重写
  const stub = stubLlm([diaryDraft('grumpy'), diaryDraft('soft')]);
  const second = await post('/sharkpig-games/diary/compose', { day: later });
  assert.equal(second.body.ok, true, '正着补写失败：' + second.body.reason);
  assert.notEqual(second.body.entry.style, 'grumpy');
  assert.equal(stub.calls.length, 2, 'D-1 同风格必须被拦下重写');
  assert.match(stub.calls[1].messages[0].content[0].text, /style-repeat:grumpy/);
});

test('十天模拟（桩）：从后往前连写 10 天 → ≥3 种风格、lyric ≤2、相邻两天不同风格', async () => {
  // 从"昨天"往回数 10 天，按用户真实翻页方向（后 → 前）依次补写。
  const days = [];
  for (let i = 0; i < 10; i++) days.push(daysAgo(-1 - i));
  const records = {};
  for (const d of days) {
    records[d] = { opens: 1, pokes: 1, firstAt: clockAt(d, 9, 0), lastAt: clockAt(d, 9, 30) };
  }
  await seedDiary(records, []);

  // 合规的 10 天序列（任意相邻 3 天互不相同）：log one soft grumpy lyric log one soft sleepy log
  const styles = ['log', 'one', 'soft', 'grumpy', 'lyric', 'log', 'one', 'soft', 'sleepy', 'log'];
  // 桩的剧本：第 0 天直接给合规稿；之后每天先给"抄 D+1 风格"的违规稿（必被拦），再给合规稿。
  // 这样 10 天 = 1 + 9×2 = 19 次调用，且被拦下的 9 次正好证明闸门看的是 D+1。
  const script = [diaryDraft(styles[0])];
  for (let i = 1; i < styles.length; i++) {
    script.push(diaryDraft(styles[i - 1]));
    script.push(diaryDraft(styles[i]));
  }
  const stub = stubLlm(script);

  for (let i = 0; i < days.length; i++) {
    const r = await post('/sharkpig-games/diary/compose', { day: days[i] });
    assert.equal(r.body.ok, true, days[i] + ' compose 失败：' + r.body.reason);
    assert.equal(r.body.entry.style, styles[i], days[i] + ' 最终风格不对：' + r.body.entry.style);
    assert.equal(r.body.entry.source, 'ai', days[i] + ' 不该降级');
  }
  assert.equal(stub.calls.length, 19, '9 天各被拦一次 + 10 次通过，共 19 次');

  const s = await get('/sharkpig-games/state');
  const entries = s.diary.entries.filter((e) => days.includes(e.day));
  assert.equal(entries.length, 10);
  // 投影是按 day 升序的，和写入顺序相反；先按日历排好再断言相邻规则
  const sorted = [...entries].sort((a, b) => (a.day < b.day ? -1 : 1));
  const used = new Set(sorted.map((e) => e.style));
  assert.ok(used.size >= 3, '十天只出现 ' + used.size + ' 种风格：' + [...used].join(','));
  assert.ok(sorted.filter((e) => e.style === 'lyric').length <= 2, 'lyric 超过 2 次');
  for (let i = 1; i < sorted.length; i++) {
    assert.notEqual(sorted[i].style, sorted[i - 1].style, '相邻两天同为 ' + sorted[i].style + '：' + sorted[i - 1].day + '/' + sorted[i].day);
  }
  // 十天里至少有一天是靠"回灌原因重写"才通过的（否则说明闸门没看 D+1）
  const retried = stub.calls.filter((c) => /上一稿被打回/.test(c.messages[0].content[0].text));
  assert.equal(retried.length, 9, '应有 9 次重写请求，实际 ' + retried.length);
});

test('喂食途中点宠物：点击回应顶掉进食，但数值照常上涨（SPEC-A5/A7）', async () => {
  for (let i = 0; i < 60; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 20, thirst: 20 });
  const before = (await get('/sharkpig-games/state')).canteen.satiety;
  const t0 = Date.now();
  const feeding = post('/sharkpig-games/feed', { key: 'snack.corn' });
  await sleep(400);
  await post('/sharkpig-games/click');   // 喂食正在演，用户点了猪
  const fed = await feeding;
  assert.equal(fed.status, 200);
  assert.equal(fed.body.ok, true, '喂食应当被接受：' + (fed.body.reason || ''));
  await sleep(1200);

  const details = (await get('/dsh-pet-7340/_events')).events
    .filter((e) => e.kind === 'anim' && Number(e.at) >= t0)
    .map((e) => String(e.detail));
  assert.ok(details.some((d) => d.includes('进食')), '应当先演进食：' + JSON.stringify(details));
  const clickIdx = details.findIndex((d) => d.includes('点击回应'));
  assert.ok(clickIdx >= 0, '点击回应应当出现（用户手势优先级最高）：' + JSON.stringify(details));
  const posesAfterClick = details.slice(clickIdx + 1).filter((d) => /状态-(昏迷|好饱)/.test(d));
  assert.deepEqual(posesAfterClick, [], '点击窗口内不该再投姿态帧：' + JSON.stringify(details));

  const s2 = await get('/sharkpig-games/state');
  assert.ok(s2.canteen.satiety > before, '数值应照常上涨（动画被打断也不能吞数值）');
});

test('连点两次宠物：两次都重放点击回应（每次一个唯一 token，不叠姿态）', async () => {
  const t0 = Date.now();
  await post('/sharkpig-games/click');
  await sleep(300);
  await post('/sharkpig-games/click');
  await sleep(900);
  const details = (await get('/dsh-pet-7340/_events')).events
    .filter((e) => e.kind === 'anim' && Number(e.at) >= t0)
    .map((e) => String(e.detail));
  const clicks = details.filter((d) => d.includes('点击回应'));
  assert.ok(clicks.length >= 2, '连点两次应各播一次：' + JSON.stringify(details));
});
test('日记事实：days[today].pig 随饱食/喂食记录 min/max（喂一口 → max 更新）', async () => {
  const today = localDay();
  // 先把今天的 pig 放到一个已知低点，同时把食堂数值拉到 80
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 80, thirst: 80 });
  const j0 = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j0.days = j0.days || {};
  j0.days[today] = {
    ...(j0.days[today] || {}),
    pig: { satietyMin: 40, satietyMax: 40, thirstMin: 40, faintTimes: 0 },
  };
  writeFileSync(SAVE_PATH, JSON.stringify(j0, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  // reload 只重读存档、不重跑 apply；补一次 grant 触发 persist，让宿主把当前 80 采进 pig
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 80, thirst: 80 });

  let pig = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[today].pig;
  assert.ok(pig, '宿主没有给今天记 days[today].pig');
  assert.equal(pig.satietyMin, 40, '落盘应保留已有的 min');
  assert.ok(pig.satietyMax >= 80, '落盘应把当前饱食 80 记进 max：' + JSON.stringify(pig));

  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 2, satiety: 92, thirst: 60 });
  pig = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[today].pig;
  assert.ok(pig.satietyMax >= 92, '设到 92 后 max 没跟上：' + JSON.stringify(pig));
  const beforeMax = pig.satietyMax;

  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.equal(r.body.ok, true, '喂食失败：' + r.body.reason);
  pig = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[today].pig;
  assert.ok(pig.satietyMax > beforeMax, '喂一口后 satietyMax 没有更新：' + JSON.stringify(pig));
  assert.equal(pig.satietyMin, 40, '喂食不该把 satietyMin 抬高');
});

test('日记事实：进入 faint 一次 → faintTimes +1（同一段昏迷不重复记）', async () => {
  const today = localDay();
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 2, satiety: 80, thirst: 80 });   // 先醒来
  let pig = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[today].pig;
  const before = Number(pig && pig.faintTimes) || 0;

  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 10, thirst: 10 });    // <15 → 昏迷
  pig = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[today].pig;
  assert.equal(pig.faintTimes, before + 1, '进入昏迷一次，faintTimes 没 +1：' + JSON.stringify(pig));
  assert.ok(pig.satietyMin <= 10, '昏迷时的饱食没有记进 min：' + JSON.stringify(pig));

  // 同一段昏迷里再次落盘：不许重复计数
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 10, thirst: 10 });
  pig = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[today].pig;
  assert.equal(pig.faintTimes, before + 1, '同一段昏迷被重复计数：' + JSON.stringify(pig));
});

test('日记：旧档没有 days[day].pig → compose 不崩、不写出"0"', async () => {
  unplugLlm();   // 强制走模板产线
  const day = daysAgo(-7);
  await seedDiaryDay(day, { opens: 1, firstAt: clockAt(day, 9, 0), lastAt: clockAt(day, 9, 30) });
  const raw = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  assert.equal(raw.days[day].pig, undefined, '前置：旧档这一天没有 pig');

  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.body.ok, true, '旧档 compose 失败：' + r.body.reason);
  assert.equal(r.body.entry.source, 'template');
  assert.equal(/undefined|NaN/.test(r.body.entry.text), false, '旧档写出了脏值：' + r.body.entry.text);
  assert.equal(/饿到 0|渴到 0|晕过 0|晕过去 0/.test(r.body.entry.text), false, '旧档缺 pig 却写出了 0：' + r.body.entry.text);
  assert.equal(r.body.entry.text.includes('我'), true, '模板日记的主语必须是"我"：' + r.body.entry.text);
  assert.equal(
    JSON.parse(readFileSync(SAVE_PATH, 'utf8')).days[day].pig,
    undefined,
    '读侧不该把缺失的 pig 补成 0',
  );
});

// ---------------------------------------------------------------- 日记 UX（预生成 / 左边界）
/**
 * 'YYYY-MM-DD' 加减天数：按 UTC 日期算（和宿主投影、core 的 shiftDay 同一口径），
 * 不依赖机器时区有没有夏令时。
 */
const shiftDayKey = (day, delta) => {
  const [y, m, d] = String(day).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + delta);
  const p = (n) => String(n).padStart(2, '0');
  return t.getUTCFullYear() + '-' + p(t.getUTCMonth() + 1) + '-' + p(t.getUTCDate());
};

/**
 * 用给定的 days / diary 覆盖存档。
 * quests.day 钉在今天：验 firstDay 时不想让 tick 顺手把 days 再 settle/prune 一遍。
 */
async function seedDiaryArchive(days, diary = []) {
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.days = days;
  j.diary = diary;
  j.quests = { ...(j.quests || {}), day: localDay() };
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
}

test('日记投影 firstDay：days 最早有效键 / 空 days = 昨天 / 不越过 365 天存档上限', async () => {
  unplugLlm();   // 不预热：这一条只验投影
  const today = localDay();
  const early = shiftDayKey(today, -40);
  const late = shiftDayKey(today, -10);

  await seedDiaryArchive({ [late]: focusDay(late), [early]: focusDay(early) }, []);
  let s = await get('/sharkpig-games/state');
  assert.equal(s.diary.firstDay, early, 'firstDay 不是 days 里最早的有效日期键：' + s.diary.firstDay);

  await seedDiaryArchive({}, []);
  s = await get('/sharkpig-games/state');
  assert.equal(s.diary.firstDay, shiftDayKey(today, -1), 'days 为空时应只能看前一日：' + s.diary.firstDay);

  // 脏存档塞了 400 天前的键：边界收在 today-365，不许跟着翻出存档上限
  const tooOld = shiftDayKey(today, -400);
  await seedDiaryArchive({ [tooOld]: focusDay(tooOld) }, []);
  s = await get('/sharkpig-games/state');
  assert.equal(s.diary.firstDay, shiftDayKey(today, -365), 'firstDay 越过了 365 天存档上限：' + s.diary.firstDay);
  assert.ok(s.diary.firstDay < s.diary.today, 'firstDay 必须早于今天');
});

test('日记预生成：跨天 tick 自动写前一日（不用调 /diary/compose，模型只调一次）', async () => {
  const today = localDay();
  const y = shiftDayKey(today, -1);
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.days = {};
  j.diary = [];
  j.quests = { ...(j.quests || {}), day: y, list: [] };
  // 前一日的事实放在事件流里：跨天时 ensureQuestDay 会 settleDay 成日记录，
  // 预生成必须读到"结算之后"的那份事实（挂在 tick 链上的意义就在这里）。
  j.events = [
    { t: clockAt(y, 9, 5), k: 'focus.start', v: null, s: 1 },
    { t: clockAt(y, 9, 30), k: 'focus.complete', v: { sec: 1500 }, s: 2 },
    { t: clockAt(y, 10, 0), k: 'app.open', v: null, s: 3 },
  ];
  j.__eventSeq = 3;
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  const stub = stubLlm([diaryDraft('log')]);

  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await sleep(2400);   // 等一拍 tick：换日 → settleDay → 预生成 → persist

  const s = await get('/sharkpig-games/state');
  assert.equal(s.quests.day, today, '换日没有完成：' + s.quests.day);
  const got = s.diary.entries.find((e) => e.day === y);
  assert.ok(got, '跨天后前一日没有自动出现（预生成没跑）：' + JSON.stringify(s.diary.entries.map((e) => e.day)));
  assert.equal(got.source, 'ai');
  assert.match(got.text, /我坐了一会儿/);
  assert.equal(stub.calls.length, 1, '预生成应只调一次模型，实际 ' + stub.calls.length);

  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).diary.find((e) => e.day === y);
  assert.ok(stored, '预生成的条目没有落盘');
});

test('日记预生成失败静默：无 ctx.llm → 条目不变、不抛、换日照常完成', async () => {
  unplugLlm();
  const today = localDay();
  const y = shiftDayKey(today, -1);
  const oldDay = shiftDayKey(today, -3);
  const oldEntry = { day: oldDay, style: 'one', source: 'template', text: '旧条目。', at: 1 };
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.days = { [y]: focusDay(y) };
  j.diary = [oldEntry];
  j.quests = { ...(j.quests || {}), day: y, list: [] };
  j.events = [
    { t: clockAt(y, 9, 5), k: 'focus.start', v: null, s: 1 },
    { t: clockAt(y, 9, 30), k: 'focus.complete', v: { sec: 1500 }, s: 2 },
  ];
  j.__eventSeq = 2;
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');

  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  await sleep(2400);   // tick 必须照常换日，且预生成不许抛异常打断它

  const s = await get('/sharkpig-games/state');
  assert.equal(s.quests.day, today, '无模型时换日被预生成影响了：' + s.quests.day);
  assert.equal(s.diary.entries.filter((e) => e.day === oldDay).length, 1, '旧条目被动了');
  assert.equal(s.diary.entries.some((e) => e.day === y), false, '无模型不该写前一日（连模板也不写）');
});

// ---------------------------------------------------------------- 游乐园 · 猜词（WP15）
const todayWord = () => pickWordForDay(localDay());
/** 把今天的猜词状态换成给定形状，再让宿主重读（和日记/委托同一套手法）。 */
async function seedArcade(arcade) {
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.arcade = arcade;
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
}
/** 今日、未猜中的干净开局（key 必须用当天的词，否则路由会按坏 key 重选）。 */
const freshArcade = () => ({
  word: { day: localDay(), key: todayWord().id, solvedAt: 0, asks: [], reward: null },
  history: [],
});
const asksOf = (n) => Array.from({ length: n }, (_, i) => ({ q: '旧问题' + i, a: '不是', at: 1 }));
const invTotal = (inventory) => Object.values(inventory || {}).reduce((n, v) => n + (Number(v) || 0), 0);

test('猜词：首次提问调模型 → 三词之一、count +1、/state 里 word === ""', async () => {
  const word = todayWord();
  await seedArcade(freshArcade());
  const stub = stubLlm(['不是']);

  const r = await post('/sharkpig-games/arcade/word', { text: '是能吃的吗' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true, '提问失败：' + r.body.reason);
  assert.ok(['是', '不是', '不好说'].includes(r.body.a), '回答不是三词之一：' + r.body.a);
  assert.equal(r.body.solved, false);
  assert.equal(r.body.arcade.count, 1, 'count 没有 +1');
  assert.equal(r.body.arcade.asks.at(-1).q, '是能吃的吗');
  assert.equal(r.body.arcade.word, '', '未猜中时响应里就泄露了答案词');

  const s = await get('/sharkpig-games/state');
  assert.equal(s.arcade.word, '', '/state 未猜中时必须投影空字符串（安全线）');
  assert.equal(s.arcade.count, 1);
  assert.equal(s.arcade.solved, false);

  assert.equal(stub.calls.length, 1, '首次提问应调一次模型');
  const prompt = stub.calls[0].messages[0].content[0].text;
  assert.ok(prompt.includes('那个词：' + word.word), '提示词里没有那个词');
  for (const t of word.traits) assert.ok(prompt.includes(t), '提示词缺属性：' + t);
  assert.match(prompt, /只输出「是」「不是」「不好说」之一/);
  assert.match(stub.calls[0].system, /答案不许改/);
  assert.match(stub.calls[0].system, /等价/);

  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).arcade;
  assert.equal(stored.word.asks.length, 1, '问答没有落盘');
  assert.equal(stored.word.solvedAt, 0);
});

test('猜词：输入含答案词 → solved、/state.arcade.word 非空、奖励只发一次', async () => {
  const word = todayWord();
  await seedArcade(freshArcade());
  const stub = stubLlm(['不是']);   // 猜中路径不该碰它
  const before = invTotal((await get('/sharkpig-games/state')).inventory);

  const r = await post('/sharkpig-games/arcade/word', { text: '我猜' + word.word });
  assert.equal(r.body.ok, true, '猜中失败：' + r.body.reason);
  assert.equal(r.body.solved, true);
  assert.equal(r.body.a, '是');
  assert.equal(r.body.arcade.word, word.word, '猜中后 /state 必须给出答案词');
  assert.ok(r.body.arcade.reward && r.body.arcade.reward.key, '猜中后没有奖励');
  assert.ok(['rare', 'common'].includes(r.body.arcade.reward.rarity), '奖励档位不对：' + r.body.arcade.reward.rarity);
  assert.equal(stub.calls.length, 0, '猜中判定不该调模型');

  const s = await get('/sharkpig-games/state');
  assert.equal(s.arcade.word, word.word);
  assert.equal(s.arcade.solved, true);
  const after = invTotal(s.inventory);
  assert.equal(after, before + 1, '奖励没有进背包（或进了两份）');

  // 猜中后再问 → solved-today，且不能再发一次奖励
  const again = await post('/sharkpig-games/arcade/word', { text: '是能吃的吗' });
  assert.equal(again.body.ok, false);
  assert.equal(again.body.reason, 'solved-today');
  assert.equal(invTotal((await get('/sharkpig-games/state')).inventory), after, '第二次请求又发了一份奖励');

  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).arcade.word;
  assert.ok(stored.solvedAt > 0, 'solvedAt 没有落盘');
  assert.ok(stored.reward && stored.reward.key, '奖励没有落盘');
});

test('猜词闸门：模型回「是，能吃的」→ 打回重写；两次都不合格 → 不好说', async () => {
  await seedArcade(freshArcade());
  const stub = stubLlm(['是，能吃的']);   // 脚本只剩一项时，重写也复用它

  const r = await post('/sharkpig-games/arcade/word', { text: '是每天见吗' });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.a, '不好说', '两次都不合格必须兜底「不好说」，实际：' + r.body.a);
  assert.equal(r.body.solved, false);
  assert.equal(stub.calls.length, 2, '不合格必须且只能重写一次');
  const retryPrompt = stub.calls[1].messages[0].content[0].text;
  assert.match(retryPrompt, /上一次输出/, '重写请求没有带上被打回的原文');
  assert.match(retryPrompt, /不合格/);
  assert.equal(r.body.arcade.count, 1);
  assert.equal(r.body.arcade.asks.at(-1).a, '不好说');
});

test('猜词历史一致：同一问题问两次，第二次 prompt 里含第一次的答案', async () => {
  await seedArcade(freshArcade());
  const stub = stubLlm(['是', '不是']);
  const q = '是能喝的吗';

  const first = await post('/sharkpig-games/arcade/word', { text: q });
  assert.equal(first.body.a, '是');
  const second = await post('/sharkpig-games/arcade/word', { text: q });
  assert.equal(second.body.a, '不是');
  assert.equal(second.body.arcade.count, 2);

  assert.equal(stub.calls.length, 2);
  const prompt2 = stub.calls[1].messages[0].content[0].text;
  assert.match(prompt2, /已经回答过的问题（答案不许改；等价问题必须同答案）/);
  assert.ok(prompt2.includes('问：' + q), '第二次 prompt 里没有第一次的问题');
  assert.match(prompt2, /答：是/, '第二次 prompt 里没有第一次的答案（一致性靠上下文）');
});

test('猜词跨天：旧词归档并换今日新词', async () => {
  const oldDay = '2020-01-01';
  await seedArcade({
    word: {
      day: oldDay,
      key: pickWordForDay(oldDay).id,
      solvedAt: 777,
      asks: [{ q: '旧的', a: '不是', at: 1 }, { q: '再问', a: '是', at: 2 }],
      reward: { key: 'snack.corn', name: '水果玉米', rarity: 'rare' },
    },
    history: [],
  });
  const stub = stubLlm(['是']);

  const r = await post('/sharkpig-games/arcade/word', { text: '是能吃的吗' });
  assert.equal(r.body.ok, true, '跨天后提问失败：' + r.body.reason);
  assert.equal(r.body.arcade.day, localDay(), '没有换到今日的词');
  assert.equal(r.body.arcade.solved, false, '新词不该是已猜中状态');
  assert.equal(r.body.arcade.count, 1);
  assert.equal(r.body.arcade.word, '');

  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).arcade;
  assert.equal(stored.word.day, localDay());
  assert.equal(stored.word.asks.length, 1, '新词的问答没有从空开始');
  const archived = stored.history.at(-1);
  assert.equal(archived.day, oldDay, '旧的一天没有归档');
  assert.equal(archived.solved, true);
  assert.equal(archived.asks, 2, '归档只记次数，实际：' + JSON.stringify(archived));
  assert.equal(stub.calls.length, 1);
});

test('猜词奖励档位：8 问内 rare、超过 common，永不 legendary', async () => {
  const word = todayWord();

  // 已有 7 问 → 猜中是第 8 问 → rare
  await seedArcade({
    word: { day: localDay(), key: word.id, solvedAt: 0, asks: asksOf(7), reward: null },
    history: [],
  });
  const rare = await post('/sharkpig-games/arcade/word', { text: '我猜' + word.word });
  assert.equal(rare.body.solved, true);
  assert.equal(rare.body.arcade.reward.rarity, 'rare', '第 8 问应给 rare');
  assert.notEqual(rare.body.arcade.reward.rarity, 'legendary');
  const catalog = (await get('/sharkpig-games/state')).catalog;
  assert.equal(catalog[rare.body.arcade.reward.key].rarity, 'rare', '奖励实物不是 rare');

  // 已有 8 问 → 猜中是第 9 问 → common
  await seedArcade({
    word: { day: localDay(), key: word.id, solvedAt: 0, asks: asksOf(8), reward: null },
    history: [],
  });
  const common = await post('/sharkpig-games/arcade/word', { text: '我猜' + word.word });
  assert.equal(common.body.solved, true);
  assert.equal(common.body.arcade.reward.rarity, 'common', '第 9 问应给 common');
  const catalog2 = (await get('/sharkpig-games/state')).catalog;
  assert.equal(catalog2[common.body.arcade.reward.key].rarity, 'common', '奖励实物不是 common');
  assert.notEqual(common.body.arcade.reward.rarity, 'legendary');
});

test('猜词落盘消毒：非法回答丢弃、asks 截到 200、坏日期归档丢弃', async () => {
  const day = localDay();
  // 205 条，其中第一条回答非法；读档清洗后应只剩 200 条且全部合法
  const asks = Array.from({ length: 205 }, (_, i) => ({
    q: '旧问题' + i,
    a: i === 0 ? '是，能吃的' : '不是',
    at: 1,
  }));
  const j = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  j.arcade = {
    word: { day, key: todayWord().id, solvedAt: 'x', asks, reward: null },
    history: [
      { day: '2026-02-30', solved: true, asks: 5 },   // 不存在的日期：整条丢
      { day, solved: true, asks: 3 },
    ],
  };
  writeFileSync(SAVE_PATH, JSON.stringify(j, null, 2), 'utf8');
  assert.equal((await post('/sharkpig-games/reload')).status, 200);
  // 触发一次落盘（/grant 会 persist），读回被 sanitizeFields 消毒后的值
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1 });

  const stored = JSON.parse(readFileSync(SAVE_PATH, 'utf8')).arcade;
  assert.equal(stored.word.solvedAt, 0, '非法 solvedAt 没被收敛成 0');
  assert.equal(stored.word.asks.length, 200, 'asks 没有截到 200：' + stored.word.asks.length);
  assert.ok(stored.word.asks.every((x) => ['是', '不是', '不好说'].includes(x.a)), '非法回答没被丢掉');
  assert.equal(stored.history.some((h) => h.day === '2026-02-30'), false, '坏日期归档没被丢掉');
  assert.deepEqual(stored.history.map((h) => h.day), [day]);

  const s = await get('/sharkpig-games/state');
  assert.equal(s.arcade.asks.length, 200);
  assert.equal(s.arcade.word, '', '未猜中时 /state 泄露了答案');
});
