/**
 * DSH 适配层：HTTP 路由
 *
 * 这里只做「读请求 → 调 core / 宿主能力 → 写响应」。业务规则一律在 core/，
 * 可变的运行时状态由 index.js 通过 deps 的 getter/setter 暴露（见 createRouteHandler 的注释）。
 *
 * 从 lib/index.js 里整段搬出来的，逐行保持原行为；不要在这里加规则。
 */
import { readFile } from 'node:fs/promises';
import {
  CATALOG, FEED_VALUE, RARITY_LABEL, RARITY_ORDER, WHEEL, MEAL_TOKEN_MAX,
  pick, maySay, dayKey, activeStreak, ensureDay, hhmmOf, normalizeIssueAt, minutesOf, planMealIssue,
  markUnlocked,
} from '../../core/economy.js';
import { MOOD_LABEL, MOOD_FORCED, resolveMood, reconcileMood, quietHourValue, mutterGate } from '../../core/mood.js';
import {
  clampFocusSec, remainMsOf, startFocusState, pauseFocusState, pausedTooLong, resumeFocusState,
  abandonFocusState, completeFocusState, focusExpired, sleepGapShift, undoAbandonState,
} from '../../core/pomodoro.js';
import { decayCanteen, canFeed, applyFeed, FULL_GUARD, DECAY_MIN_PER_POINT } from '../../core/canteen.js';
import { recordRound } from '../../core/progress.js';
import { applyReward } from '../../core/stock.js';
import { MOOD_SAY, planMoodSay, nextMutterClock, planMutter } from '../../core/lines.js';
import { settingsPatch } from '../../core/settings.js';
import { USER_ACTION_MS } from '../../core/pose.js';
import { exchangePlan, wheelPlan } from '../../core/wheel.js';
import { BACKUP_DIR, BACKUP_KEEP, STATE_FILE, defaultState, loadState, listBackups, backupNow } from '../../lib/save.js';
import { PET_ROUTE } from '../../lib/pet.js';

/**
 * @param {object} deps
 *   函数/常量：pet、pose、P、persist、remainMs、syncMenu、syncMealTokens、enterIdle、startFocus、
 *   finishFocus、tick、moodView、snapshot、json、readJsonBody、readBody、handleLabel、markAction、
 *   moodSay、openWaiters、startGuardLoop、stopGuardLoop、ROUTE、GOBBLE_ANIM、PLACE_MODE_ENABLED、
 *   FEED_LINES_EAT、FEED_LINES_DRINK、CANTEEN_REFUSE
 *   可变状态（getter/setter）：state、port、openAt、openPanel、pendingFeed、actionBusyUntil、
 *   lastPos、selftest、selftestAt、feedSeq
 */
export function createRouteHandler(deps) {
  const {
    pet, pose, P, persist, remainMs, syncMenu, syncMealTokens, enterIdle, startFocus, finishFocus, tick,
    moodView, snapshot, json, readJsonBody, readBody, handleLabel, markAction, moodSay, openWaiters,
    startGuardLoop, stopGuardLoop, nowMs, feedLineFor,
    ROUTE, GOBBLE_ANIM, PLACE_MODE_ENABLED, FEED_LINES_EAT, FEED_LINES_DRINK, CANTEEN_REFUSE,
  } = deps;

  return async (req, res) => {
    // 一次请求内用的快照；凡是会被引擎在 await 期间改的，走 deps.xxx 现读
    let state = deps.state;
    let port = deps.port;
    let pendingFeed = deps.pendingFeed;
    let actionBusyUntil = deps.actionBusyUntil;
    let lastPos = deps.lastPos;
    let selftest = deps.selftest;
    let selftestAt = deps.selftestAt;
    let feedSeq = deps.feedSeq;
    const openAt = deps.openAt;
    const openPanel = deps.openPanel;

        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const rest = url.pathname.slice(ROUTE.length) || '/';
        try {
          if (rest.startsWith('/pic/') && req.method === 'GET') {
            const name = decodeURIComponent(rest.slice(5)).replace(/[^A-Za-z0-9._-]/g, '');
            try {
              // 本文件在 adapters/dsh/，素材在包根的 assets/food/ —— 要退两层（搬出 lib/index.js 时这里少退了一层，全站图片 404）
        const buf = await readFile(new URL('../../assets/food/' + name, import.meta.url));
              res.statusCode = 200;
              res.setHeader('content-type', 'image/png');
              res.setHeader('cache-control', 'no-cache');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }
          // 调试接口守卫：需要自定义头。浏览器跨站 POST 无法带自定义头（会触发预检且服务端不放行），
          // 所以这既挡 CSRF，也不影响本地 curl / 测试脚本。
          const DEV_PATHS = ['/grant', '/reset', '/clear', '/selftest', '/selftest/run', '/reload', '/mood/eval', '/mood/stop', '/mutter/eval', '/meal/token', '/meal/eval', '/backup/save', '/backup/restore'];
          if (DEV_PATHS.includes(rest) && req.headers['x-dsh-games-dev'] !== '1') {
            return json(res, 403, { ok: false, reason: 'dev-only' });
          }
          // 把磁盘上的存档重新读进内存（测试结束后用，避免内存里的测试数据覆盖真实存档）
          if (rest === '/reload' && req.method === 'POST') {
            state = deps.state = loadState();
            return json(res, 200, { ok: true, inventory: Object.keys(state.inventory || {}).length });
          }
          // 长轮询：菜单点击后立即返回，最迟 20 秒超时（前端会重新挂上）
          if (rest === '/wait-open' && req.method === 'GET') {
            const since = Number((req.url || '').split('since=')[1] || 0) || 0;
            if (openAt && openAt !== since) return json(res, 200, { openAt, openPanel });
            let finished = false;
            let timer = null;
            const finish = (v) => {
              if (finished) return;
              finished = true;
              openWaiters.delete(finish);
              if (timer) clearTimeout(timer);
              json(res, 200, v);
            };
            timer = setTimeout(() => finish({ openAt: 0 }), 20000);
            openWaiters.add(finish);
            req.on('close', () => {
              if (finished) return;
              finished = true;
              openWaiters.delete(finish);
              clearTimeout(timer);
            });
            return;
          }
          // 拖拽这类宠物自身交互会绕过我们的锁、把姿态顶掉；前端在拖拽结束时打这里，
          // 立刻把强制状态姿态重新按上去（最多 1 帧的视觉延迟）
          if (rest === '/mood/resync' && req.method === 'POST') {
            const r = await pose.resync();
            if (r.skipped) return json(res, 200, { ok: true, skipped: true, phase: r.phase });
            return json(res, 200, { ok: true, mood: moodView(nowMs()) });
          }
          // 强制状态下点击/菜单动作的回应：让宠物说一句（6 秒内不重复叨叨）
          if (rest === '/mood/say' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const kind = body && body.kind === 'menu' ? 'menu' : 'click';
            try {
              const r = await moodSay(kind);
              return json(res, 200, r);
            } catch (e) {
              return json(res, 500, { ok: false, reason: 'server-error', detail: String(e && e.stack || e).slice(0, 400) });
            }
          }
          // 前端自建右键菜单（强制状态下宠物本体点不动了）走这里
          if (rest === '/menu/action' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const label = body && typeof body.label === 'string' ? body.label : '';
            const okLabel = ['🍅 番茄钟', '🐷 猪猪食堂', '🔔 勿扰：关', '🔕 勿扰：开', '🍖 猪猪食堂'].includes(label)
              || label.includes('番茄钟') || label.includes('食堂') || label.includes('勿扰');
            if (!okLabel) return json(res, 400, { ok: false, reason: 'bad-label' });
            await handleLabel(label);
            return json(res, 200, { ok: true, label });
          }
          // 存档版本备份：查看 / 立即备份 / 回滚
          if (rest === '/backup/list' && req.method === 'GET') {
            const list = listBackups().map((b) => ({
              name: b.name,
              at: b.at,
              size: b.size,
              ageMin: Math.round((Date.now() - b.at) / 60000),
            }));
            return json(res, 200, { ok: true, dir: BACKUP_DIR, keep: BACKUP_KEEP, list });
          }
          if (rest === '/backup/save' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const name = backupNow((body && body.reason) || 'manual', true);
            return json(res, 200, name ? { ok: true, name } : { ok: false, reason: 'no-state-file' });
          }
          if (rest === '/backup/restore' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const want = body && typeof body.name === 'string' ? body.name.replace(/[^0-9A-Za-z._-]/g, '') : '';
            if (!want) return json(res, 400, { ok: false, reason: 'bad-request' });
            const src = join(BACKUP_DIR, want);
            if (!existsSync(src)) return json(res, 404, { ok: false, reason: 'not-found' });
            // 回滚前先把当前存档也留一份，避免回滚本身不可逆
            backupNow('before-restore', true);
            copyFileSync(src, STATE_FILE);
            state = deps.state = loadState();
            persist();
            await syncMenu(true);
            return json(res, 200, { ok: true, restored: want, inventory: Object.keys(state.inventory || {}).length });
          }
          // 用户点了宠物身体（由本插件客户端上报）：dsh-pet 的点击动作是纯客户端播放，
          // 宿主 /state 看不到，所以这里开一个「用户动作窗口」，让姿态引擎彻底让路。
          if (rest === '/click' && req.method === 'POST') {
            markAction(USER_ACTION_MS, 'pet-click');
            return json(res, 200, { ok: true, untilMs: USER_ACTION_MS });
          }
          if (rest === '/state' && req.method === 'GET') return json(res, 200, snapshot());
          // 纯函数探针：传入数值 + 上一次状态 + now，只返回判定结果，不碰存档
          if (rest === '/mood/eval' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const ts = Number.isFinite(Number(body.now)) ? Number(body.now) : nowMs();
            const mood = resolveMood(
              { satiety: body.satiety, thirst: body.thirst },
              body.prev && typeof body.prev === 'object' ? body.prev : null,
              ts,
            );
            return json(res, 200, { ok: true, mood });
          }
          // 纯函数探针：碎碎念门禁（测试与手工排查用，不读写节流状态）
          if (rest === '/mutter/eval' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const hour = Number.isFinite(Number(body.hour)) ? Number(body.hour) : new Date(nowMs()).getHours();
            const gate = mutterGate({
              moodCode: String(body.mood ?? ''),
              phase: String(body.phase ?? 'idle'),
              dnd: !!body.dnd,
              panelOpen: !!body.panelOpen,
              quiet: body.quiet !== undefined ? !!body.quiet : quietHourValue(hour),
              recent: Math.max(0, Math.round(Number(body.recent) || 0)),
            });
            return json(res, 200, { ok: true, gate });
          }
          if (rest === '/start' && req.method === 'POST') {
            // 专注/暂停中不重开（避免重置倒计时）；休息只是建议，允许直接开下一轮
            if (P().phase === 'focus' || P().phase === 'paused') {
              return json(res, 200, { ...snapshot(), ok: false, reason: 'busy' });
            }
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            // 读 body 是异步的：这期间另一个请求可能已经开了新的一轮，必须复查
            if (P().phase === 'focus' || P().phase === 'paused') {
              return json(res, 200, { ...snapshot(), ok: false, reason: 'busy' });
            }
            if (P().phase === 'break') await enterIdle();
            const raw = Number(body.focusSec);
            // 60s ~ 24h；非法值走设置里的值（夹取规则在 core/pomodoro.js）
            const dur = Number.isFinite(raw) ? clampFocusSec(raw) : undefined;
            // 把用户选的时长记进设置，下次打开面板保持
            if (dur) {
              P().settings.focusSec = dur;
              persist();
            }
            await startFocus(dur);
            return json(res, 200, snapshot());
          }
          if (rest === '/pause' && req.method === 'POST') {
            const s = P();
            if (s.phase !== 'focus') return json(res, 200, { ...snapshot(), ok: false, reason: 'wrong-phase' });
            if (s.phase === 'focus') {
              const paused = pauseFocusState(s, { now: nowMs() });
              const { remainMs: pausedLeft, ...pausedPatch } = paused;   // remainMs 只是返回值，别写进存档
              Object.assign(s, pausedPatch);
              if (pausedLeft <= 0) {
                await finishFocus(true);
                return json(res, 200, snapshot());
              }
              stopGuardLoop();
              persist();
              // 暂停就别继续占着宠物（否则它会僵在原地直到锁过期）
              if (port) await pet.unlock(port);
              await syncMenu(true);
              if (port) await pet.say(port, '暂停了？那我等你', 3000);
            }
            return json(res, 200, snapshot());
          }
          if (rest === '/resume' && req.method === 'POST') {
            const s = P();
            if (s.phase !== 'paused') return json(res, 200, { ...snapshot(), ok: false, reason: 'wrong-phase' });
            if (s.phase === 'paused') {
              // A-1：暂停超过 2 小时不再允许继续（否则暂停几天再点继续也算完成一轮、照样发奖）
              if (pausedTooLong(s, { now: nowMs() })) {
                s.phase = 'idle';
                s.endsAt = 0;
                s.pausedAt = 0;
                s.pausedRemainMs = 0;
                s.pausedTotalMs = 0;
                s.lastExpired = { at: nowMs(), reason: 'paused-too-long' };
                persist();
                await syncMenu(true);
                if (port) await pet.say(port, '暂停太久了，这一轮算作废', 4000);
                return json(res, 200, { ...snapshot(), ok: false, reason: 'paused-too-long' });
              }
              Object.assign(s, resumeFocusState(s, { now: nowMs() }));
              persist();
              await syncMenu(true);
              startGuardLoop();
              if (port) await pet.say(port, '继续吧', 3000);
            }
            return json(res, 200, snapshot());
          }
          if (rest === '/mood/stop' && req.method === 'POST') {
          await pose.stop();   // /mood/stop 走引擎自己的收尾（BUG-52）
          pose.moodAnim.enters = 0;
          pose.moodAnim.loops = 0;
return json(res, 200, { ok: true, phase: pose.moodAnim.phase, stopped: true });
        }
        if (rest === '/abandon' && req.method === 'POST') {
            const s = P();
            if (s.phase === 'focus' || s.phase === 'paused') await finishFocus(false);
            else await enterIdle();
            return json(res, 200, snapshot());
          }
          if (rest === '/feed' && req.method === 'POST') {
            if (pendingFeed) return json(res, 200, { ...snapshot(), ok: false, reason: 'busy-eating', retryInMs: 2200 });
            // 专注/休息中允许"快速投喂"：直接加数值、不播进食动画（否则会顶掉站岗并解掉锁）
            // 只有番茄钟在跑时才快速投喂（站岗持锁，不能让吃饭把锁顶掉）。
            // 姿态播放中/昏迷躺平都必须照常演出：用户点食物就是想看它吃——让路交给动作窗口，
            // 窗口结束后姿态引擎会自己躺回去（2026-11-27：把这里改成"强制姿态也快速投喂"，
            // 结果食物直接消失、既不播动画也不走过去吃）。
            const quickFeed = P().phase !== 'idle';
            pendingFeed = deps.pendingFeed = true;
            try {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const key = String(body.key ?? '');
            const item = CATALOG[key];
            if (!item) return json(res, 200, { ...snapshot(), ok: false, reason: 'unknown-item' });
            if ((state.inventory[key] ?? 0) <= 0) return json(res, 200, { ...snapshot(), ok: false, reason: 'out-of-stock' });
            if (body.dryRun) {
              // 自测专用：只算"能喂多少"，不扣库存、不改数值、不驱动宠物（浏览器侧自测会用到）
              const dryItem = CATALOG[key];
              return json(res, 200, {
                ...snapshot(),
                ok: true,
                dryRun: true,
                applied: {
                  food: dryItem.kind === 'snack' ? (dryItem.value ?? 30) : 3,
                  drink: dryItem.kind === 'drink' ? (dryItem.value ?? 30) : 2,
                },
              });
            }
            const c = state.canteen;
            // 好饱（full）状态允许喂食：用户已否决「好饱禁止喂食」，旧的 95 阈值不再拦零食
            const fullNow = reconcileMood(c, nowMs(), { userAction: true }).code === 'full';   // N27：喂到很饱时不能被 30s 保持期误判 too-full
            if (quickFeed) {
              // 专注中：只结算数值与库存，不动宠物
              const guard = canFeed(c, item, { fullNow });
              if (!guard.ok) return json(res, 200, { ...snapshot(), ok: false, reason: guard.reason });
              state.inventory[key] = (state.inventory[key] ?? 0) - 1;
              if (state.inventory[key] <= 0) delete state.inventory[key];
              state.feedCounts = state.feedCounts || {};
              state.feedCounts[key] = (state.feedCounts[key] || 0) + 1;
              const fed = applyFeed(c, item);   // 封顶 100 + 实际涨幅/溢出 都在 core/canteen.js
              Object.assign(c, fed.patch);
              const qApplied = fed.applied;
              reconcileMood(c, nowMs(), { userAction: true });   // N27：快速投喂同样立即生效
              persist();
              void syncMenu(true);
              if (port) await pet.say(port, feedLineFor(item), 3000);
              return json(res, 200, { ...snapshot(), ok: true, fed: key, quick: true, applied: qApplied });
            }
            if (item.kind === 'snack' && c.satiety >= FULL_GUARD && !fullNow) {
              if (port) await pet.say(port, pick(CANTEEN_REFUSE), 3000);
              return json(res, 200, { ...snapshot(), ok: false, reason: 'too-full' });
            }
            if (item.kind === 'drink' && c.thirst >= FULL_GUARD) {
              if (port) await pet.say(port, pick(['喝不下了…', '先等一会儿再喝']), 3000);
              return json(res, 200, { ...snapshot(), ok: false, reason: 'too-full' });
            }

            // 先扣库存（避免连点重复投喂），数值等它真的开口吃再涨
            state.inventory[key] = (state.inventory[key] ?? 0) - 1;
            if (state.inventory[key] <= 0) delete state.inventory[key];

            const val = FEED_VALUE[item.rarity] ?? 18;
            const gainFood = item.kind === 'snack' ? val : 3;
            const gainDrink = item.kind === 'drink' ? val : 2;

            const placeMode = PLACE_MODE_ENABLED && body.mode === 'place' && Number.isFinite(Number(body.x)) && Number.isFinite(Number(body.y));
            const eatUrl = `http://127.0.0.1:${port}${PET_ROUTE}/thumb/${encodeURIComponent('鲨猪')}/${encodeURIComponent(GOBBLE_ANIM)}.webm?v=2`;

            if (port) {
              if (placeMode) {
                // ① 只在小猪空闲时允许（站岗中不差遣它）
                if (P().phase !== 'idle') {
                  state.inventory[key] = (state.inventory[key] ?? 0) + 1;
              persist(); // 退回库存
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'pet-busy' });
                }
                const tx = Math.max(0, Math.min(1, Number(body.x)));
                // 中心对准食物：食物画在宠物图层下面，猪一站过去就把它挡住（符合"背身偷吃"的镜头）
                const ty = Math.max(0.04, Math.min(0.96, Number(body.y)));
                let sx = 0.5;
                let sy = 0.5;
                const hint = (body.from && Number.isFinite(Number(body.from.x)) && Number.isFinite(Number(body.from.y)))
                  ? body.from
                  : (lastPos && nowMs() - lastPos.at < 5000 ? lastPos : null);
                if (hint) {
                  sx = Math.max(0, Math.min(1, Number(hint.x)));
                  sy = Math.max(0, Math.min(1, Number(hint.y)));
                }
                const dist = Math.hypot(tx - sx, ty - sy);
                const dur = Math.round(Math.max(1500, Math.min(3600, 1100 + dist * 2200)));
                // 赶路专用：裁掉了原片段开头 1.75 秒静止，避免人未走、位置先飘
                const walkUrl = `http://127.0.0.1:${port}${PET_ROUTE}/thumb/${encodeURIComponent('鲨猪')}/${encodeURIComponent('移动-赶路')}.webm?v=1`;
                // ② 走路本身也要占住窗口：不然姿态循环会在半路把它按回躺姿
                markAction(dur + 600, 'walk');
                pose.noteOurClip('移动-赶路', dur + 2500);
                await pet.lock(port);
                await new Promise((r) => setTimeout(r, 120));
                // ③ 走路片段
                await pet.fetch(port, '/anim', { body: { url: walkUrl }, lock: true });
                await new Promise((r) => setTimeout(r, 90));
                // ④ ease-out 采样（先快后慢，到位自然减速）
                const steps = Math.max(10, Math.min(70, Math.round(dur / 40)));
                let aborted = false;
                for (let i = 1; i <= steps; i++) {
                  const u = i / steps;
                  const p = u * u * (3 - 2 * u); // smoothstep：先慢起步→加速→到位减速（ease-out 起步会像弹射）
                  const r = await pet.fetch(port, '/position', {
                    body: { x: sx + (tx - sx) * p, y: sy + (ty - sy) * p, mode: 'line', duration: 50 },
                    lock: true,
                  });
                  if (r && r.ok === false) {
                    // 锁被用户交互抢走：中止这次差遣，不硬拉
                    aborted = true;
                    break;
                  }
                  await new Promise((r2) => setTimeout(r2, 40));
                }
                if (aborted) {
                  state.inventory[key] = (state.inventory[key] ?? 0) + 1;
                  pet.unlock(port);
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'preempted' });
                }
              }
              // 原地背身猛吃
              // 整个演出（进食 4.2s + 回味 2.6s + 收尾）都不许抢：窗口短了姿态会在回味前插回来，
              // 用户看到的就是「吃两口就被按回去」。收尾那条 setTimeout 会在 11.8s 处 reassert。
              markAction(11500, 'eat');
              // 进食是我们自己投的：登记一下，别让姿态循环把它当成「别人的动作」白等预算
              pose.noteOurClip(GOBBLE_ANIM, 8000);
              const eatRes = await pet.fetch(port, '/anim', { body: { url: eatUrl }, lock: true }); // 持锁期间必须带 lock
              if (!eatRes || eatRes.ok === false) {
                // 动画没播成：把库存还回去，别让玩家白丢一份（白盒 BUG-27）
                state.inventory[key] = (state.inventory[key] ?? 0) + 1;
                actionBusyUntil = deps.actionBusyUntil = 0;   // 别白压 7.5 秒动作窗口
                await pet.unlock(port, { force: true });
                return json(res, 200, { ...snapshot(), ok: false, reason: (eatRes && eatRes.reason) || 'anim-failed' });
              }
              // 等它转过身、真正开始吃，再让数值上涨
              await new Promise((r) => setTimeout(r, 2200));
            }

            const mySeq = ++feedSeq;
            // 吃完（约 10 秒后）主动切回待机，避免趴着的姿态被随机动作硬切
            if (port) {
              setTimeout(() => {
                if (mySeq !== feedSeq) return;
                if (P().phase !== 'idle') return;   // A-9：站岗在跑时别插回味动作
                void (async () => {
                  try {
                    markAction(2800, 'aftertaste');   // 回味片长 2.6s，窗口别比它长太多，否则吃完多站半秒
                    pose.noteOurClip('吃什么-舔嘴回味-短', 6000);
                    // 喂食收尾动作：绕过「强制状态不许插动作」的闸门（否则被自己的 mood-locked 挡掉且不留痕）
                    await pet.fetch(port, '/anim', { body: { url: pet.aftertasteUrl(port) }, lock: true });
                  } catch { /* ignore */ }
                })();
              }, 8300);
              setTimeout(() => {
                if (mySeq !== feedSeq) return;
                // A-9：喂完 12 秒内用户可能已经开了番茄钟——那时站岗正持锁，
                // 这里绝不能 petUnlock + 待机，否则会打断站岗一次
                if (P().phase !== 'idle') return;
                void (async () => {
                  await pet.unlock(port);
                  // 强制姿态（昏迷/好饱）时绝不投「待机」：那一帧会把刚补上的姿态盖掉，
                  // 用户看到的就是「吃完就呆站着」。直接让姿态引擎立刻补一帧。
                  if (moodView(nowMs()).forced) { pose.reassert(); return; }
                  await pet.fetch(port, '/anim', { body: { name: '待机' } });
                })();
              }, 11800);
            }
            state.feedCounts = state.feedCounts || {};
            state.feedCounts[key] = (state.feedCounts[key] || 0) + 1;
            const beforeSat = c.satiety;
            const beforeThi = c.thirst;
            c.satiety = Math.min(100, c.satiety + gainFood);
            c.thirst = Math.min(100, c.thirst + gainDrink);
            const applied = {
              food: Math.round((c.satiety - beforeSat) * 10) / 10,
              drink: Math.round((c.thirst - beforeThi) * 10) / 10,
              overflow: Math.round(Math.max(0, beforeSat + gainFood - 100) * 10) / 10,
            };
            reconcileMood(c, nowMs(), { userAction: true });   // N27：喂食是用户动作，跳过保持期立即生效
            persist();
            void syncMenu(true);
            // 等它真的开始咀嚼再说话（点击后约 3.2 秒）
            if (port) setTimeout(() => void pet.say(port, pick(item.kind === 'snack' ? FEED_LINES_EAT : FEED_LINES_DRINK), 3000), 1000);
            return json(res, 200, { ...snapshot(), ok: true, fed: item.key ?? key, applied });
            } finally {
              pendingFeed = deps.pendingFeed = false;
            }
          }
          // 合成：3 份同种食材 → 1 份同类的更高稀有度
          if (rest === '/exchange' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const key = String(body.key ?? '');
            const plan = exchangePlan(state, key, { now: Date.now() });   // 规则在 core/wheel.js
            if (!plan.ok) return json(res, 200, { ...snapshot(), ok: false, reason: plan.reason });
            Object.assign(state, plan.patch);
            persist();
            await syncMenu(true);
            if (port) await pet.say(port, '我把 ' + CATALOG[plan.toKey].emoji + ' ' + CATALOG[plan.toKey].name, 4000);
            return json(res, 200, { ...snapshot(), ok: true, got: { key: plan.toKey, item: CATALOG[plan.toKey] } });
          }
          // 撤销放弃：恢复剩余时间，不改默认时长
          if (rest === '/undo' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const s = P();
            const plan = undoAbandonState(s, { now: nowMs() });   // 只认服务端记的剩余，死活开不出 24h
            if (!plan.ok) return json(res, 200, { ...snapshot(), ok: false, reason: plan.reason });
            Object.assign(s, plan.patch);
            persist();
            await syncMenu(true);
            if (port) startGuardLoop();
            return json(res, 200, { ...snapshot(), ok: true, undone: true });
          }
          if (rest === '/skip' && req.method === 'POST') {
            if (P().phase !== 'break') return json(res, 200, { ...snapshot(), ok: false, reason: 'wrong-phase' });
            if (P().phase === 'break') await enterIdle();
            return json(res, 200, snapshot());
          }
          if (rest === '/settings' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const s = P();
            // 校验与夹取在 core/settings.js：要么全改、要么全不改
            const { patch, bad } = settingsPatch(body);
            if (bad.length) return json(res, 200, { ...snapshot(), ok: false, reason: 'bad-settings', fields: bad });
            Object.assign(s.settings, patch);
            persist();
            await syncMealTokens();   // 改了发放时间点：补发今天已过的新点位
            await syncMenu(true);
            return json(res, 200, snapshot());
          }
          // 开发用：直接给 n 张饭票（上限 2）。同时把今天已过的发放点记为已处理，避免 tick 又补
          if (rest === '/meal/token' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const n = Math.round(Number(body.n));
            if (!Number.isFinite(n) || n < 0) return json(res, 200, { ...snapshot(), ok: false, reason: 'bad-n' });
            const c = state.canteen;
            const now = new Date();
            const nowMin = now.getHours() * 60 + now.getMinutes();
            c.tokens = Math.min(MEAL_TOKEN_MAX, n);
            c.issued = {
              day: dayKey(now),
              slots: normalizeIssueAt(P().settings.mealIssueAt).filter((p) => minutesOf(p) <= nowMin),
            };
            persist();
            await syncMenu(true);
            return json(res, 200, { ...snapshot(), ok: true, tokens: c.tokens });
          }
          // 纯函数探针：饭票发放计划（时间相关逻辑不依赖真实时钟）
          if (rest === '/meal/eval' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const now = new Date();
            const at = hhmmOf(body.at);
            if (at) now.setHours(Number(at.slice(0, 2)), Number(at.slice(3)), 0, 0);
            const plan = planMealIssue({
              now,
              settings: { mealIssueAt: body.issueAt },
              tokens: body.tokens,
              issued: body.issued,
            });
            return json(res, 200, { ok: true, plan });
          }
          if (rest === '/pos' && req.method === 'POST') {
            try {
              const b = JSON.parse((await readBody(req)) || '{}');
              if (Number.isFinite(Number(b.x)) && Number.isFinite(Number(b.y))) {
                lastPos = deps.lastPos = { x: Math.max(0, Math.min(1, Number(b.x))), y: Math.max(0, Math.min(1, Number(b.y))), at: nowMs() };
              }
            } catch {
              /* ignore */
            }
            return json(res, 200, { ok: true });
          }
          if (rest === '/selftest/run' && req.method === 'POST') {
            selftestAt = deps.selftestAt = nowMs();
            selftest = deps.selftest = null;
            return json(res, 200, { ok: true, selftestAt });
          }
          if (rest === '/selftest' && req.method === 'POST') {
            try {
              selftest = deps.selftest = JSON.parse((await readBody(req)) || 'null');
            } catch {
              selftest = deps.selftest = { error: 'bad-json' };
            }
            return json(res, 200, { ok: true });
          }
          // 开发用：直接发库存（生产可删）
          // 饭点转盘：每转一次消耗 1 张饭票（devUnlimitedWheel 时不限次数、不扣票）
          if (rest === '/meal' && req.method === 'POST') {
            const c = state.canteen;
            const plan = wheelPlan(state, { now: Date.now(), unlimited: !!P().settings.devUnlimitedWheel });
            if (!plan.ok) return json(res, 200, { ...snapshot(), ok: false, reason: plan.reason });
            const { tokens: nextTokens, ...wheelPatch } = plan.patch;   // 票记在 canteen 上，不在 state 顶层
            Object.assign(state, wheelPatch);
            c.tokens = nextTokens;
            // 领到就是领到：不"饿了就当场吃掉"（用户反馈抽到却被自动吃掉，容易误以为丢东西）
            const { index, key, item, ate, applied } = plan;
            reconcileMood(c, nowMs());
            persist();
            await syncMenu(true);
            if (port) await pet.say(port, '领到 ' + item.emoji + ' ' + item.name + '，收进仓库啦', 4000);
            return json(res, 200, { ...snapshot(), ok: true, index, got: { key, item }, ate, applied });
          }

          // 开发用：清空库存
          if (rest === '/clear' && req.method === 'POST') {
            backupNow('before-clear', true);   // 清空/重置前强制留一份
            state.inventory = {};
            persist();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }          if (rest === '/grant' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const key = String(body.key ?? '');
            const n = Math.max(1, Math.min(20, Math.round(Number(body.n) || 1)));
            if (!CATALOG[key]) return json(res, 200, { ok: false, reason: 'unknown-item' });
            state.inventory[key] = Math.min(99, (state.inventory[key] ?? 0) + n);
            markUnlocked(state, key);
            if (Number.isFinite(Number(body.satiety))) state.canteen.satiety = Math.max(0, Math.min(100, Number(body.satiety)));
            if (Number.isFinite(Number(body.thirst))) state.canteen.thirst = Math.max(0, Math.min(100, Number(body.thirst)));
            reconcileMood(state.canteen, nowMs());
            persist();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }          if (rest === '/reset' && req.method === 'POST') {
            backupNow('before-reset', true);   // 清空/重置前强制留一份
            state = deps.state = defaultState();
            // 开发重置给干净状态：今天已过的发放点先记为已处理，避免 tick 立刻补票（测试才可复现）
            {
              const now = new Date();
              const nowMin = now.getHours() * 60 + now.getMinutes();
              state.canteen.issued = {
                day: dayKey(now),
                slots: normalizeIssueAt(state.pomodoro.settings.mealIssueAt).filter((p) => minutesOf(p) <= nowMin),
              };
            }
            reconcileMood(state.canteen, nowMs());
            persist();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }
          return json(res, 404, { ok: false, error: 'not found' });
        } catch (err) {
          // 请求体坏了属于客户端错误：返回 400，且不回显堆栈
          const msg = String((err && err.message) || err);
          const bad = /JSON|Unexpected|Unexpected end/i.test(msg);
          return json(res, bad ? 400 : 500, { ok: false, reason: bad ? 'bad-request' : 'server-error' });
        }
      
  };
}
