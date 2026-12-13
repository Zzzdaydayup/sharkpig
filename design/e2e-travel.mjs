import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../standalone/create-host.mjs';

const home = mkdtempSync(join(tmpdir(), 'spg-e2e-'));
const host = await createHost({ port: 0, dataHome: home, runtime: 'off' });
const base = host.url + '/sharkpig-games';
const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' }, body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const get = async (p) => (await fetch(base + p)).json();
const log = (k, v) => console.log(String(k).padEnd(30), JSON.stringify(v));

/** 把存档里的 leftAt 往前拨，模拟时间流逝（只动独立沙箱的存档） */
async function rewind(ms) {
  const file = join(home, 'dsh-pet', 'sharkpig-games.json');
  const j = JSON.parse(readFileSync(file, 'utf8'));
  j.travel.leftAt -= ms;
  writeFileSync(file, JSON.stringify(j));
  await post('/reload', {});
}

try {
  await post('/grant', { key: 'snack.corn', n: 6 });
  log('初始', (await get('/state')).travel.trip.status);
  let r = await post('/travel/pack', { dest: 'chengdu', slots: ['snack.corn', 'snack.corn'] });
  log('pack 成都(深度)', { ok: r.body.ok, planDays: r.body.travel?.trip?.planDays, foodNeed: r.body.travel?.trip?.foodNeed, hungry: r.body.travel?.trip?.hungry, fc: r.body.travel?.trip?.failChance });

  const DAY = 86400000;
  await rewind(DAY);            // 过一天
  await new Promise((x) => setTimeout(x, 1200));
  let t = (await get('/state')).travel.trip;
  log('第 1 天后', { day: t.day, segs: (t.segments || []).length, pending: t.pending && t.pending.options });

  r = await post('/travel/choice', { kind: 'stay' });
  log('选多留一天', { ok: r.status, extraDays: r.body.travel?.trip?.extraDays, totalDays: r.body.travel?.trip?.totalDays });

  await rewind(DAY); await new Promise((x) => setTimeout(x, 1200));
  await rewind(DAY); await new Promise((x) => setTimeout(x, 1200));
  t = (await get('/state')).travel.trip;
  log('再两天后', { day: t.day, due: t.due, segs: (t.segments || []).length });

  await rewind(DAY); await new Promise((x) => setTimeout(x, 1500));
  t = (await get('/state')).travel.trip;
  log('到点后', { status: t.status, cardId: t.cardId ? 'yes' : '', restH: t.restRemainMs ? Math.round(t.restRemainMs / 3600000) : 0 });

  r = await post('/travel/pack', { dest: 'kyoto', slots: [] });
  log('休息中出发', { status: r.status, reason: r.body.reason });
} catch (e) {
  console.error('E2E ERROR', e.message);
} finally {
  await host.close();
  rmSync(home, { recursive: true, force: true });
}
