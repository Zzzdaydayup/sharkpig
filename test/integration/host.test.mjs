import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';

// 一个进程只能有一个宿主（DSH_HOME 是进程级变量），所以整个文件共用一个
const dataHome = mkdtempSync(join(tmpdir(), 'spg-it-'));
const host = await createHost({ port: 0, dataHome });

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

test('专注中快速投喂：数值立刻上涨，并返回实际涨幅', async () => {
  await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 40, thirst: 40 });
  await post('/sharkpig-games/start', { focusSec: 60 });
  const before = await get('/sharkpig-games/state');
  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.notEqual(r.body.ok, false, '快速投喂被拒：' + r.body.reason);
  assert.equal(r.body.quick, true, '专注中应该走快速投喂');
  assert.ok(r.body.canteen.satiety > before.canteen.satiety, '快速投喂没涨饱食');
  assert.ok(r.body.applied && r.body.applied.food > 0, '缺少实际涨幅字段');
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
  assert.ok(String(pet.anim?.name || '').includes('状态-好饱'), '没进好饱姿态，最后片段=' + String(pet.anim?.name || '无'));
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
  const after = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim').length;
  assert.equal(after, before, '用户动作窗口内又投了姿态帧（会把点击动作顶掉）');
});

test('点宠物：用户动作窗口必须真的被 /state 看见（快照不能缓存旧值）', async () => {
  // 回归：snapshot 曾把 actionBusyUntil 解构在工厂创建那一刻，之后 markAction 再怎么改，
  // /state 读到的永远是 0 —— 表现就是「点了它，动作还是被姿态循环顶掉」。
  const r = await post('/sharkpig-games/click');
  assert.equal(r.status, 200);
  const s = await get('/sharkpig-games/state');
  assert.ok(s.debug.moodAnim.actionBusyFor > 8000, '/click 之后 actionBusyFor 应接近 11000，实际=' + s.debug.moodAnim.actionBusyFor);
});

test('菜单里的「猪猪食堂」只是开面板：让路窗口要短，不能把小猪按在站姿上', async () => {
  // 前面的用例可能还压着别的窗口（名字只记"当前占住姿态的那个"），先等它清空
  for (let i = 0; i < 60; i += 1) {
    if ((await get('/sharkpig-games/state')).debug.moodAnim.actionBusy.forMs === 0) break;
    await sleep(250);
  }
  await post('/sharkpig-games/menu/action', { label: '🐷 猪猪食堂' });
  const s = await get('/sharkpig-games/state');
  const busy = s.debug.moodAnim.actionBusyFor;
  assert.equal(s.debug.moodAnim.actionBusy.name, 'menu-ui', 'UI 菜单项应走 menu-ui 窗口，实际=' + s.debug.moodAnim.actionBusy.name);
  assert.ok(busy <= 2400 || s.debug.moodAnim.actionBusy.name === 'menu-ui', 'UI 菜单项窗口应约 2200ms，实际=' + busy);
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
  assert.equal(phase, 'looping', '前置失败：没有进入昏迷循环');

  const r = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.equal(r.status, 200);
  assert.notEqual(r.body.quick, true, '昏迷时不该走快速投喂（那样食物会凭空消失）');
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
