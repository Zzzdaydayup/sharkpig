/** Invoked by test/run.ps1 after matching the sandbox with the listening process. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { playFight } from './fight.mjs';
import { travel } from './travel.mjs';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const origin = process.argv[2];
const testDesktop = process.argv[3] === '--desktop';
const home = realpathSync.native(process.env.DSH_HOME);
assert.equal(dirname(home), realpathSync.native(tmpdir()));
assert.match(basename(home), /^spg-[\w-]+$/);
assert.ok(existsSync(join(home, '.spg-sandbox')));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const port = new URL(origin).port;
assert.ok(port && port !== '3080' && existsSync(join(home, 'web-' + port + '.pid')));
const tokenFile = join(home, 'token.txt');
const token = existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '';
const manifest = JSON.parse(readFileSync(new URL('../../lib/client-build.json', import.meta.url)));
const out = join(import.meta.dirname, '../out', (testDesktop ? 'desktop-' : 'accept-') + Date.now());
mkdirSync(out, { recursive: true });
console.log('Evidence ' + out);
const browser = await chromium.launch({
  executablePath: (!testDesktop && process.argv[3]) || process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(6000);
const errors = [], calls = [], passed = [];
let failure = '';
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => {
  if (m.type() === 'warning' && /打鲨猪|\[fight\]|\[spg-fight\]/i.test(m.text())) errors.push(m.text());
});
page.on('response', res => {
  const path = new URL(res.url()).pathname;
  if (!path.startsWith('/sharkpig-games/')) return;
  if (res.status() >= 400) errors.push(path + ' ' + res.status());
  if (res.request().method() === 'POST') calls.push(path.slice('/sharkpig-games'.length));
});
function check(value, title) {
  assert.ok(value, title);
  passed.push(title);
  console.log('PASS ' + title);
}
const at = selector => page.locator(selector);
const shot = name => page.screenshot({ path: join(out, name + '.png'), timeout: 6000 });
async function api(path, body) {
  const url = origin + '/sharkpig-games/' + path;
  const r = body === undefined ? await page.request.get(url) :
    await page.request.post(url, { data: body, headers: { 'x-dsh-games-dev': '1' } });
  assert.equal(r.status(), 200, path);
  const data = await r.json();
  assert.notEqual(data.ok, false, path + ' ' + data.reason);
  return data;
}
async function until(read, test, label, ms = 8000, interval = 70) {
  const end = Date.now() + ms;
  do {
    const value = await read();
    if (test(value)) return value;
    await sleep(interval);
  } while (Date.now() < end);
  throw Error('超时 ' + label);
}
const state = () => api('state');
const runtime = () => api('runtime');
const action = name => until(runtime, s => s.intent.action === name, name);
const pet = at('[data-spg-runtime-root] canvas').first();
async function menu(title) {
  // A mounted canvas can still be transparent while the first atlas loads.
  // Locate the center of the drawn sprite, including clipped small windows.
  const point = await until(() => pet.evaluate(el => {
    const {width:w,height:h}=el, box=el.getBoundingClientRect();
    const pixels=el.getContext('2d').getImageData(0,0,w,h).data;
    let x=0,y=0,n=0;
    for(let j=0;j<h;j+=3) for(let i=0;i<w;i+=3) {
      if(pixels[4*(j*w+i)+3] < 150) continue;
      x+=i; y+=j; n++;
    }
    return n>30 ? {x:x/n*box.width/w,y:y/n*box.height/h} : null;
  }), Boolean, '可点击的桌宠首帧');
  await pet.click({ button: 'right', position:point });
  const item = at('[data-spg-menu-item]').filter({ hasText: title });
  await item.waitFor();
  return item;
}
const ctx = { page, home, pet, menu, state, runtime, api, at, shot, check, until, calls };
try {
  // Exchange the fresh staging token in this browser's isolated cookie jar. Never log the URL.
  if (token) assert.ok((await page.request.get(origin + '/?token=' + encodeURIComponent(token))).ok());
  await api('reset', {});
  const rt = await runtime();
  check(rt.enabled && rt.build.ok && rt.build.id === manifest.id, 'Canvas build ' + manifest.id);
  await page.goto(origin);
  await pet.waitFor();
  const welcome = page.getByText('继续', { exact: true });
  if (await welcome.isVisible()) await welcome.click();
  const start = page.getByText('开始使用', { exact: true });
  if (await start.waitFor({timeout:1500}).then(() => true, () => false)) {
    await page.keyboard.press('Escape');
    await start.waitFor({ state: 'hidden' });
  }
  if (testDesktop) {
    const {desktop} = await import('./desktop.mjs');
    await desktop({...ctx, chromium, origin, out, errors});
  } else await verifyHost(rt);
  check(!errors.length, '无页面异常、战斗异常或插件 HTTP 错误 ' + errors.join(', '));
} catch (e) {
  await shot('failed').catch(() => {});
  failure = token ? String(e.stack).replaceAll(token,'[hidden]') : String(e.stack);
  console.error(failure, errors);
  process.exitCode = 1;
} finally {
  writeFileSync(join(out, 'result.json'), JSON.stringify({build:manifest.id, passed, errors, calls, failure, ok:!process.exitCode}, null, 2));
  if (testDesktop) writeFileSync(join(out, 'report.md'), [
    '# 桌面模式验收 · ' + (process.exitCode ? '失败' : '通过'), '',
    '使用隔离的 DSH、Chrome 和 Electron。多屏通过模拟显示器布局及鼠标屏幕坐标验证，窗口、渲染、命中和拖动逻辑运行在真实 Electron 中。', '',
    '[原始结果](result.json) · [屏幕坐标](displays.json) · [木牌菜单](sign.png)', '',
    '## 已通过 ' + passed.length + ' 项', '', ...passed.map(title => '- ' + title), '',
  ].join('\n'));
  await browser.close();
}

async function verifyHost(rt) {
  const pixels = () => pet.evaluate(el => {
    const box = el.getBoundingClientRect();
    const rgba = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
    let count = 0, sum = 0;
    for (let i = 3; i < rgba.length; i += 20) if (rgba[i] > 60) { count++; sum += rgba[i - 2]; }
    return { count, sum, scale: box.width / el.width };
  });
  const px = await until(pixels, p => p.count > 100, '首帧像素');
  check(await at('[data-spg-runtime-root] canvas').count() === 1, '只有一个桌宠画布');
  check(Math.abs(px.scale - rt.display.scale) < .001, '画布实际比例等于 display.scale');
  await api('grant', {key:'snack.corn', n:2, satiety:96, thirst:55});
  const full = await action('状态-好饱-循环');
  check((await state()).canteen.mood.code === 'full', '好饱状态与运行时一致');
  const hues = new Set();
  const untilTime = Date.now() + 60000;
  do {
    const s = await runtime();
    assert.equal(s.intent.action, full.intent.action, 'SPEC-A1 意外动作');
    assert.equal(s.intent.at, full.intent.at, '同状态不得重置动画');
    hues.add((await pixels()).sum);
    await sleep(380);
  } while (Date.now() < untilTime);
  check(hues.size > 3, 'SPEC-A1 好饱连续 60 秒无抢占且图集持续换帧');
  for (const key of ['snack.corn','snack.jianbing']) {
    const loaded = await page.evaluate(async k => {
      const image = new Image();
      image.src = '/sharkpig-games/pic/' + k + '.png';
      await image.decode();
      return image.naturalWidth > 1 && image.naturalHeight > 1;
    },key);
    check(loaded, '浏览器实际解码投喂图片 ' + key);
  }
  await api('start', {focusSec:60});
  await action('work');
  check((await state()).phase === 'focus', '专注站岗优先于好饱');
  await api('feed', {key:'snack.corn',mode:'direct'});
  const eat = await action('进食-张嘴接食');
  check(!!eat.overlay || eat.effects?.length, 'SPEC-A7 站岗时接食有食物叠层');
  await action('work');
  check((await state()).phase === 'focus', '直接投喂后恢复站岗和原计时');
  await api('abandon',{});
  await action(full.intent.action);
  check((await state()).phase === 'idle', '结束专注回到好饱');
  await api('grant', {key:'snack.corn',n:1,satiety:10,thirst:60});
  await action('sleep');
  check((await state()).canteen.mood.code === 'faint', '昏迷进入 sleep');
  await pet.click();
  await action('react');
  await action('sleep');
  check((await state()).canteen.mood.forced, '点击回应后恢复昏迷');
  await api('reset', {});
  await until(runtime, r => r.intent.action !== 'sleep', '醒来');
  check((await state()).canteen.mood.code === 'ok', '解除强制状态');
  await (await menu('勿扰')).click();
  await until(state, s=>s.settings.dnd, '开启勿扰');
  check((await api('travel/tick')).dnd && (await api('life/tick')).dnd, '旅行轮询保留勿扰');
  const dnd = await menu(/勿扰.*开/);
  check(await dnd.isVisible(), 'SPEC-A6 勿扰菜单与服务器一致');
  await dnd.click();
  await until(state,s=>!s.settings.dnd,'关闭勿扰');
  const canteen = await menu('猪猪食堂');
  const startAt = Date.now();
  await canteen.click();
  await at('.spg-pixel').first().waitFor();
  const elapsed = Date.now() - startAt;
  check(elapsed <= 800, 'SPEC-A3 右键进入食堂 ' + elapsed + 'ms');
  await at('.spg-close').click();
  await playFight(ctx);
  await travel(ctx);
}
