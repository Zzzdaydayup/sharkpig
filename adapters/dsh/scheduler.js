/**
 * DSH 适配层：调度
 *
 * 每秒一拍的主时钟（tick）、菜单自愈定时器、菜单点击长轮询。
 * 这里只负责「什么时候跑、跑什么」，跑的内容在 core/ 与引擎函数里；
 * 可变运行时状态通过 deps 的 getter/setter 读写（快照式传递会读到旧值）。
 */
import { CATALOG, activeStreak, dayKey, pick, maySay } from '../../core/economy.js';
import { reconcileMood } from '../../core/mood.js';
import { decayCanteen } from '../../core/canteen.js';
import { focusExpired, sleepGapShift } from '../../core/pomodoro.js';
import { PET_ROUTE, GUARD_ANIM } from '../../lib/pet.js';

export function createScheduler(deps) {
  const {
    alive, amActive, diag, life, P, ensureDay, syncMealTokens, finishFocus, persist, log, nowMs,
    pose, director, pet, maybeMutter, maybeWhisper, maybeAmbient, syncMenu, handleLabel, menuLabels, clickDiag,
    runtime,
    BEG_BELOW, BEG_GAP_MS, MENU_REFRESH_MS, OWNER,
  } = deps;

  let ticking = null;
  let menuTimer = null;
  let pollAbort = null;

  async function tick() {
    if (!alive()) return;
    // 旅行到点自动结算：45 分钟离屏，回到 home；不阻塞番茄钟/食堂。
    // 单独兜住：旅行写盘失败也不能让整拍（站岗/姿态/番茄钟）停摆。
    if (typeof deps.travelTick === 'function') {
      try { deps.travelTick(); } catch (err) { log('旅行 tick 失败：' + String(err)); }
    }
    const s = P();
    // R2/T21：运行时开启后旧引擎整拍闭嘴。番茄钟/食堂/委托这些业务照常推进，
    // 但姿态、碎碎念、环境演出、站岗一律不碰宠物（新渲染器是唯一写者）。
    const runtimeOn = !!(runtime && runtime.enabled);
    ensureDay(s);
    // —— 饭票：到点自动发（离线补当天已过的点，上限 2 张）——
    void syncMealTokens();
    // 插件被关了很久（>2h）且这轮早该结束：按失效处理，别第二天开机白拿奖励
    if (focusExpired(s, { now: Date.now() })) {
      s.phase = 'idle';
      s.endsAt = 0;
      s.pausedRemainMs = 0;
      s.lastExpired = { at: Date.now(), focusSec: s.focusSec || 0 };
      persist();
      log('本轮已过期（离开超过 2 小时），不计奖励');
    }
    // 合盖/休眠：两次 tick 间隔过大说明机器睡过，把这段顺延掉，别当成"专注完成"
    {
      const nowTick = Date.now();
      const gap = s.lastTickAt ? nowTick - s.lastTickAt : 0;
      s.lastTickAt = nowTick;
      const shifted = sleepGapShift(s, { gapMs: gap });
      if (shifted) {
        s.endsAt = shifted.endsAt;
        persist();   // 顺延要立刻落盘，否则短时间连崩两次会重复顺延
        log('检测到 ' + Math.round(gap / 60000) + ' 分钟休眠，已顺延本轮结束时间');
      }
    }
    // —— 食堂：饱食/水分随时间下降 ——
    {
      const c = deps.state.canteen;
      const nowT = Date.now();
      // 它不在家时自己会张罗吃的：不进衰减（lastDecayAt 仍前移，避免一回来就补扣 8 小时）。
      const awayNow = !!(deps.state.secondLife && deps.state.secondLife.status === 'away')
        || !!(deps.state.travel && deps.state.travel.status === 'away');
      const decayed = awayNow
        ? { patch: { lastDecayAt: nowT }, decayed: false }
        : decayCanteen(c, { now: nowT });   // 8 小时封顶 / 时间回拨 都在 core 里
      Object.assign(c, decayed.patch);
      if (decayed.decayed) {
        // —— 关系层：每天第一次见面，说一句"它记得你"的话 ——
    if (maySay('beg', s.settings) && deps.port) {
      const todayM = dayKey();
      if (deps.state.lastSeenDay !== todayM) {
        const stats = deps.state.dayStats || {};
        const y = new Date(nowT - 86400000);
        const yKey = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
        const yRounds = stats[yKey] || 0;
        const gapDays = deps.state.lastSeenDay ? Math.round((new Date(todayM) - new Date(deps.state.lastSeenDay)) / 86400000) : 0;
        const fav = Object.entries(deps.state.feedCounts || {}).sort((a, b2) => b2[1] - a[1])[0];
        let line = '';
        if (gapDays >= 2) line = gapDays + ' 天没见，我以为你把我删了';
        else if (activeStreak(deps.state) >= 2) line = '连续第 ' + activeStreak(deps.state) + ' 天，今天来一轮？';
        else if (yRounds > 0) line = '昨天做了 ' + yRounds + ' 轮，今天呢？';
        else if (fav && CATALOG[fav[0]]) line = '上次那个' + CATALOG[fav[0]].name + '，还有吗';
        if (line) void pet.say(deps.port, line, 5000);
        deps.state.lastSeenDay = todayM;
      }
    }

        // 只在它闲着的时候嘟囔，专注中不打断
        const idle = s.phase === 'idle';
        if (deps.port && idle && maySay('beg', s.settings) && c.satiety < BEG_BELOW && nowT - (c.lastBegFood ?? 0) > BEG_GAP_MS) {
          c.lastBegFood = nowT;
          void pet.say(deps.port, pick(['有点饿了…', '肚子在叫', '想吃点东西']), 4000);
        }
        if (deps.port && idle && maySay('beg', s.settings) && c.thirst < BEG_BELOW && nowT - (c.lastBegDrink ?? 0) > BEG_GAP_MS) {
          c.lastBegDrink = nowT;
          void pet.say(deps.port, pick(['好渴…', '想喝点什么', '嘴巴干了']), 4000);
        }

        if (++deps.canteenSaveTick >= 30) {
          deps.canteenSaveTick = 0;
          persist();
          void syncMenu(true);
        }
      }
    }
    // —— 状态判定 / 强制状态动画仲裁 / 碎碎念：每 tick 都跑 ——
    // 不放在衰减分支里：系统时间被回拨、衰减被冻住时，状态和动画也得继续推进
    {
      const moodNowT = Date.now();
      const moodNowRes = reconcileMood(deps.state.canteen, moodNowT);
      if (moodNowRes.changed) persist();
      if (deps.port && !runtimeOn) {
        await pose.sync(moodNowRes);
        maybeMutter(moodNowRes, moodNowT);
        maybeWhisper(moodNowRes, moodNowT);
        maybeAmbient(moodNowRes, moodNowT);
      }
    }
    // —— 番茄钟站岗：一段循环租约 ——
    // 编排器在片尾前 300ms 自动重播（片长来自素材实测 10042ms），
    // 不再有"每 9.8s 猜一次、最差露 0.76s 待机"的量化误差；锁的续租也归编排器。
    if (!runtimeOn) {
      if (s.phase === 'focus' && deps.port && !pet.isHoldLocked()) {
        const lease = director.snapshot().lease;
        if (!lease || lease.kind !== 'guard') {
          const r = director.request({ kind: 'guard', token: 'guard:focus', clips: [{ name: GUARD_ANIM }], loop: true, interruptible: 'immediate' });
          if (r.accepted) deps.lastGuardPost = Date.now();
          else log('站岗被推迟：' + r.reason);
        }
      } else if (s.phase !== 'focus') {
        const lease = director.snapshot().lease;
        if (lease && lease.kind === 'guard') director.stop({ kind: 'guard' });
      }
    }
    if (s.phase === 'idle' || s.phase === 'paused') return;
    if (nowMs() >= s.endsAt) {
      if (s.phase === 'focus') await finishFocus(true);
      else if (s.phase === 'break') {
        s.phase = 'idle';
        s.endsAt = 0;
        persist();
        await syncMenu(true);
        if (deps.port) await pet.say(deps.port, '休息结束，下一轮？', 4000);
      }
      return;
    }
    if (s.phase === 'focus') {
      const leftMin = Math.ceil((s.endsAt - nowMs()) / 60000);
      if (s.lastBeatMin - leftMin >= 5) {
        s.lastBeatMin = leftMin;
        // 按进度选词：20% 别说"过半了"
        const totalMin = Math.max(1, Math.round((Number(s.focusSec) || 1500) / 60));
        const donePct = Math.min(1, Math.max(0, (totalMin - leftMin) / totalMin));
        const text = donePct >= 0.8 ? pick(['快到头了', '最后一小段']) : donePct >= 0.5 ? '过半了' : '还剩 ' + leftMin + ' 分钟';
        deps.state.lastSupervise = { text, m: leftMin, at: nowMs() };
        // 安静模式：只在面板里显示，不在嘴边冒泡
        if (deps.port && maySay('supervise', s.settings)) await pet.say(deps.port, text, 4000);
      }
    }
  }

  const CLICK_WAIT_MS = 8000;    // 低于宠物端 10s 上限，超时时刻可控（全 null 回复的判据要用）
  const CLICK_STOLEN_MS = 5000;  // 空回复早于这个时刻 = 有别的 waiter 比我们先读走了 → 被偷
  const pollSleep = (ms) => new Promise((res) => setTimeout(res, ms));

  /** 注销一次再重注册：把排在队首的旧 waiter 叫醒清掉，然后自己重新排到队首。 */
  async function reapMenuWaiters(ac) {
    if (!alive() || !deps.port) return false;
    try {
      const r = await fetch(
        `http://127.0.0.1:${deps.port}${PET_ROUTE}/menu/item?owner=${encodeURIComponent(OWNER)}`,
        { method: 'DELETE', signal: ac.signal },
      );
      if (!alive()) return false;   // 期间自己被取代：别把新实例刚注册的菜单也带走
      if (!r.ok) return false;
      clickDiag.purges++;
    } catch {
      return false;
    }
    deps.menuSig = '';                   // 菜单刚被注销，强制重注册
    await syncMenu(true);
    return alive();
  }

  async function pollClicks(ac) {
    if (!alive()) return;   // 只有卸载后才停：这一层若被实例门挡住，点击就没人接了（delivered:false）
    const self = { id: life.id, ac };
    diag().pollers.add(self);
    clickDiag.running = true;
    try {
      // 热重载接管：先叫醒上一实例残留的 waiter，再排队。
      // 为什么要清两次：上一实例被取代时可能正好有一条请求"在飞"，它会在我们的 DELETE
      // **之后**才落到宠物端并占住队首（DELETE 叫不醒还不存在的东西）。等它落定再清一次，
      // 队首才干净。这段窗口只有几百毫秒，之后才真正开始排队。
      // 冷启动（epoch 1）没有旧 waiter，别动菜单，免得白闪一下。
      if (life.epoch > 1) {
        await reapMenuWaiters(ac);
        if (!alive()) return;
        await pollSleep(400);
        if (!alive()) return;
        await reapMenuWaiters(ac);
        if (!alive()) return;
      }
      diag().pollStarts++;
      while (!ac.signal.aborted) {
        if (!alive()) return;
        clickDiag.polls++;
        if (!deps.port) {
          await pollSleep(1000);
          continue;
        }
        const t0 = Date.now();
        let j;
        try {
          j = await pet.menuEventsOnce(deps.port, CLICK_WAIT_MS, ac);
          if (!alive()) return;
        } catch {
          if (ac.signal.aborted || !alive()) return;
          await pollSleep(1500);
          continue;
        }
        if (!alive()) return;
        if (!j?.ok) {
          clickDiag.lastReason = String(j?.reason || 'not-ok');
          if (j?.reason === 'unknown-owner') await syncMenu(true);
          await pollSleep(500);
          continue;
        }
        const evs = j.events;
        // events 是完整映射 { label: petId | null }，只有值非 null 的才是"这次被点了"
        let labels = [];
        if (Array.isArray(evs)) {
          labels = evs.map((e) => (typeof e === 'string' ? e : String(e?.label ?? '')));
        } else if (evs && typeof evs === 'object') {
          labels = Object.entries(evs)
            .filter(([, v]) => v !== null && v !== undefined && v !== false)
            .map(([k]) => k);
        }
        if (!labels.length) {
          clickDiag.idleReplies++;
          clickDiag.trace.push({ park: t0, ms: Date.now() - t0, n: 0, reaps: clickDiag.purges });
          if (clickDiag.trace.length > 12) clickDiag.trace.shift();
          // 超时才会在 CLICK_WAIT_MS 之后返回全 null；提前返回说明队首还有别的 waiter
          // 把这次点击读走了。重新排队抢回队首（配合下面的探针定位是谁在偷）。
          if (Date.now() - t0 < CLICK_STOLEN_MS) {
            clickDiag.stolen++;
            await reapMenuWaiters(ac);
          }
          continue;
        }
        clickDiag.trace.push({ park: t0, ms: Date.now() - t0, n: labels.length, reaps: clickDiag.purges });
        if (clickDiag.trace.length > 12) clickDiag.trace.shift();
        for (const label of labels) {
          if (!label) continue;
          if (!alive()) return;
          try {
            await handleLabel(String(label));
          } catch (err) {
            deps.lastClick = { label, at: nowMs(), error: String(err) };
          }
          if (!alive()) return;
        }
      }
    } finally {
      diag().pollers.delete(self);
      clickDiag.running = false;
    }
  }

  function start() {
  let tickBusy = false;
  let tickStartAt = 0;
  ticking = setInterval(() => {
    // 已不是活动实例（被新实例取代）：静默停机，绝不改状态、绝不写盘（N32）
    if (!amActive()) { try { clearInterval(ticking); } catch { /* ignore */ } return; }
    // 看门狗：上一拍卡死（宠物端无响应）超过 8s 就强制放行，避免整个插件停摆
    if (tickBusy && Date.now() - tickStartAt > 8000) {
      console.warn('[sharkpig-games] tick 超时，强制复位');
      tickBusy = false;
    }
    if (tickBusy) return;
    tickBusy = true;
    tickStartAt = Date.now();
    tick()
      .catch((e) => {
            deps.lastTickError = { at: Date.now(), message: String((e && e.message) || e) };
            console.warn('[sharkpig-games] tick 失败：', e);
          })
      .finally(() => {
        tickBusy = false;
      });
  }, 1000);
  if (typeof ticking.unref === 'function') ticking.unref();

  // 周期性强制重注册：菜单被其它工具覆盖时能自愈
  menuTimer = setInterval(async () => {
    if (!deps.port) return;
    try {
      const r = await fetch(`http://127.0.0.1:${deps.port}${PET_ROUTE}/state`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!r.ok) return;
      const j = await r.json();
      const items = j?.sections?.menu?.data?.items ?? [];
      const mine = items.filter((it) => it?.owner === OWNER).map((it) => it.label);
      const want = menuLabels();
      // 只要"实际菜单"和"应有的"不是同一组就重注册。
      // 原来只判"缺项"，所以文案过期（dnd 已是 false 但菜单还写「勿扰：开」）永远不自愈。
      const sameSet = want.length === mine.length && want.every((w) => mine.includes(w));
      if (!sameSet) await syncMenu(true);
    } catch {
      /* ignore */
    }
  }, MENU_REFRESH_MS);
  if (typeof menuTimer.unref === 'function') menuTimer.unref();

  pollAbort = new AbortController();
  void pollClicks(pollAbort);
  }

  function stop() {
    if (ticking) { try { clearInterval(ticking); } catch { /* ignore */ } ticking = null; }
    if (menuTimer) { try { clearInterval(menuTimer); } catch { /* ignore */ } menuTimer = null; }
    try { pollAbort?.abort(); } catch { /* ignore */ }
    pollAbort = null;
  }

  return { start, stop, tick };
}
