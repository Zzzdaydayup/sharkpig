/**
 * DSH 适配层：快照与 HTTP 工具
 *
 * snapshot() 是前端唯一的状态出口（/state），只做投影、不含规则——规则都在 core/。
 * 可变运行时状态通过 deps 的 getter 现读（/reset 会整体替换 state）。
 */
import { remainMsOf } from '../../core/pomodoro.js';
import {
  CATALOG, FEED_VALUE, MEAL_TOKEN_MAX, RARITY_LABEL, WHEEL,
  activeStreak, dayKey, hhmmOf, minutesOf, normalizeIssueAt, nextIssueAt, planMealIssue, pick, maySay,
} from '../../core/economy.js';
import {
  MOOD_ANIM, MOOD_FORCED, MOOD_HOLD_MS, MOOD_LABEL, MUTTER_HOURLY_MAX, quietHourValue, reconcileMood, resolveMood,
} from '../../core/mood.js';
import { FULL_GUARD, DECAY_MIN_PER_POINT } from '../../core/canteen.js';
import { settleDay, eventDay } from '../../core/events.js';
import { deriveProgress } from '../../core/quests.js';
import { GROW_QUEST, QUEST_POOL } from '../../core/quests-catalog.js';
import { STYLES, isDiaryDay } from '../../core/diary.js';
import { ARCADE_ANSWERS, ASKS_MAX, wordById } from '../../core/arcade-word.js';
import { DIARY_KEEP } from '../../lib/save.js';
import { character } from '../../lib/character.js';

// 展示字段（text/how/where/doneLine）是数据表里的契约；纸条实例由 core/quests.makeQuest 生成时
// 只带判定字段，所以投影按 id 回查定义表，顺便让旧存档里已 roll 的纸条也能立刻用上新文案。
const QUEST_DEFS = new Map(QUEST_POOL.map((q) => [q.id, q]));

/** 'YYYY-MM-DD' 加减天数（按 UTC 日期算，不受本地夏令时影响——和 core/diary.js 同一口径）。 */
function shiftDayKey(day, delta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + Number(delta || 0));
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}

/**
 * /state.diary.firstDay —— 左翻的最早边界（DIARY-DESIGN §8）。
 *
 * 三条兜底，缺一不可：
 *   ① 取 `state.days` 里**最早的有效日期键**（只算今天以前的：今天还没过完，不能当一页）；
 *   ② 没有可用日记录（新存档 / 只有今天）→ 昨天，只能看前一日；
 *   ③ 再早也不许越过 365 天存档上限（脏存档塞了 2020 年的键，边界也只到 today-365）。
 *
 * 边界交给前端做 `Math.max(firstDay, latest-365)`；这里给的是"有事实的最早一天"。
 * @param {unknown} days state.days（脏值一律当空表）
 * @param {string} today 'YYYY-MM-DD'
 * @returns {string}
 */
function diaryFirstDay(days, today) {
  const floor = shiftDayKey(today, -365);
  const table = days && typeof days === 'object' && !Array.isArray(days) ? days : {};
  let earliest = '';
  for (const day of Object.keys(table)) {
    if (!isDiaryDay(day) || day >= today) continue;   // 坏键 / 今天 / 未来都不算
    if (!earliest || day < earliest) earliest = day;
  }
  if (!earliest) return shiftDayKey(today, -1);
  return earliest < floor ? floor : earliest;
}

export function createSnapshot(deps) {
  const {
    P, pet, pose, life, nowMs, remainMs, moodStateView, catalogView, log,
    alive, diag, buildSnapshot, FETCH_WATCH, BEG_BELOW, moodDiagCounts, clickDiag,
  } = deps;
  // 会变的值一律现读：解构会在工厂创建那一刻把值定死（state 被 /reset 换掉、租约随时在变）

  const json = (res, status, obj) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
  };

  /** 统一解析 JSON body：空 → {}；非对象（null/1/"x"/[]）→ null，调用方回 400 */
  async function readJsonBody(req) {
    const raw = String((await readBody(req)) || '');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);   // 语法错误交给上层 catch → 400
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  }

  const readBody = (req) =>
    new Promise((resolve) => {
      let buf = '';
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        resolve(v);
      };
      // 客户端只发 headers 不发 body 时不能永远挂着
      const timer = setTimeout(() => finish(''), 8000);
      if (typeof timer.unref === 'function') timer.unref();
      req.on('data', (c) => {
        buf += c;
        if (buf.length > 1e6) {
          finish('');
          try { req.destroy(); } catch { /* ignore */ }
        }
      });
      req.on('end', () => { clearTimeout(timer); finish(buf); });
      req.on('close', () => { clearTimeout(timer); finish(buf); });
      req.on('error', () => { clearTimeout(timer); finish(''); });
    });

  /** 给前端/P2 动画仲裁用：始终返回 code/label/forced/sinceAt 四件套 */
  const moodView = (ts) => {
    const r = reconcileMood(deps.state.canteen, ts);
    return { code: r.code, label: r.label, forced: r.forced, sinceAt: r.sinceAt };
  };

  const snapshot = () => {
    // 一次遍历算完 14 天：今日/近 7 天/前 7 天/逐日数组共用，避免每个请求 21 次 new Date
    const agg = (() => {
      const stats = deps.state.dayStats || {};
      let weekNow = 0;
      let weekPrev = 0;
      const d7 = [];
      for (let i = 0; i < 14; i++) {
        const k = dayKey(new Date(Date.now() - i * 86400000));
        const c = stats[k] || 0;
        if (i < 7) {
          weekNow += c;
          d7.unshift({ d: k, n: c });
        } else {
          weekPrev += c;
        }
      }
      return { weekNow, weekPrev, d7 };
    })();
    const s = P();
    // —— 委托投影（docs/QUEST-DESIGN.md §8）——
    // 派生 / 窗口 / 末日型不落 prog：每次投影按当日事件现算，读到的永远是此刻的进度。
    const quests = (() => {
      const q = deps.state.quests && typeof deps.state.quests === 'object' ? deps.state.quests : {};
      const day = typeof q.day === 'string' && q.day ? q.day : dayKey();
      const now = nowMs();
      const events = (Array.isArray(deps.state.events) ? deps.state.events : [])
        .filter((e) => e && eventDay(e.t) === day);
      // 和 questCtx 同一口径：跨天前不落盘，读时现算；awayGaps 由 settleDay 保留
      const record = settleDay(deps.state.events, day, deps.state.days && deps.state.days[day]);
      const list = (Array.isArray(q.list) ? q.list : []).map((item) => {
        if (!item || typeof item !== 'object') return null;
        const goal = item.goal && typeof item.goal === 'object' ? item.goal : {};
        const def = QUEST_DEFS.get(item.id) || (item.id === GROW_QUEST.id ? GROW_QUEST : null);
        const isGrow = item.dim === 'grow' || item.id === GROW_QUEST.id;
        // 标题以数据表为准（旧存档里今天已 roll 的纸条也能立刻换新文案）；
        // grow 的 text 是当天题库题面，必须用实例上的值。
        const text = isGrow
          ? String(item.text || (def && def.text) || '')
          : String((def && def.text) || item.text || '');
        const need = Math.max(1, Math.floor(Number(item.need) || 1));
        const incremental = goal.kind === 'counter' || goal.kind === 'flag';
        const view = incremental
          ? { prog: Math.max(0, Math.min(need, Number(item.prog) || 0)), need, closable: Number(item.doneAt) > 0 }
          : deriveProgress(item, { days: { [day]: record }, day, now, events });
        const prog = incremental
          ? view.prog
          : Math.max(0, Math.min(need, Number(view.prog) || 0));
        const needs = typeof item.needs === 'string' ? item.needs : 'none';
        return {
          id: item.id,
          dim: item.dim,
          text,
          how: String((item.how || (def && def.how)) || ''),
          where: String((item.where || (def && def.where)) || 'none'),
          doneLine: String((item.doneLine || (def && def.doneLine)) || ''),
          reward: item.reward,   // 普通纸条是 'common'/'rare'/'ticket'；grow 是 { kind:'knowledge' }
          need,
          prog,
          done: Number(item.doneAt) > 0 || (view.closable && prog >= need),
          claimed: Number(item.claimedAt) > 0,
          needs,
          // foot：一句话说清"这张为什么还不能领"，比装神秘更重要（§5.3 / §8）
          foot: goal.kind === 'absence' ? '等今晚过了才知道'
            : needs === 'confirm' ? '你说做到了就算数'
              : goal.kind === 'teach' ? '讲讲看 ›' : '',
        };
      }).filter(Boolean);
      return {
        day,
        allDone: Number(q.allDoneAt) > 0,
        claimable: list.filter((x) => x.done && !x.claimed).length,
        streakAll: Number(q.streakAll) || 0,
        list,
      };
    })();
    return {
      ok: true,
      phase: s.phase,
      endsAt: s.endsAt,
      remainMs: remainMs(),
      totalMs: (s.phase === 'break' ? (s.breakSec ?? s.settings.shortBreakSec) : s.focusSec) * 1000,
      roundsToday: s.roundsToday,
      roundsTotal: s.roundsTotal,
      breakLong: !!s.breakSec && s.breakSec > (s.settings.shortBreakSec || 0),
      pity: Number(deps.state.pity || 0),
      achievedAll: deps.state.achievedAll || 0,
      quests,
      // —— 日记投影（DIARY-DESIGN §9，契约冻结：只有 day/style/source/text/at）——
      // blocks 留在存档里排障，前端只读 text；末尾 30 条、按 day 升序；
      // 永远只有 day < 今天 的条目 —— 今天没过完，写出来就是假的（前端默认翻到昨天）。
      diary: (() => {
        const today = dayKey();
        const entries = (Array.isArray(deps.state.diary) ? deps.state.diary : [])
          .filter((e) => e && typeof e.day === 'string' && e.day < today)
          .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
          .slice(-DIARY_KEEP)
          .map((e) => ({
            day: e.day,
            style: STYLES.includes(e.style) ? e.style : 'none',
            source: e.source === 'ai' ? 'ai' : 'template',
            text: typeof e.text === 'string' ? e.text : '',
            at: Number(e.at) || 0,
          }));
        return { entries, today, firstDay: diaryFirstDay(deps.state.days, today) };
      })(),
      // —— 游乐园 · 猜词投影（docs/ARCADE-WORD-DESIGN.md §5 / §7，契约冻结）——
      // 安全线：**未猜中时 word 必须是空字符串**，答案词绝不出现在客户端状态里。
      // 跨天但 tick/路由还没跑：把旧词当作不存在（不投影旧答案），等下一次 ensure 归档换词。
      arcade: (() => {
        const today = dayKey();
        const a = deps.state.arcade && typeof deps.state.arcade === 'object' && !Array.isArray(deps.state.arcade)
          ? deps.state.arcade : {};
        const raw = a.word && typeof a.word === 'object' && !Array.isArray(a.word) && a.word.day === today
          ? a.word : null;
        const asks = (Array.isArray(raw && raw.asks) ? raw.asks : [])
          .filter((x) => x && typeof x === 'object' && typeof x.q === 'string' && ARCADE_ANSWERS.includes(x.a))
          .slice(-ASKS_MAX)
          .map((x) => ({ q: x.q, a: x.a }));
        const solved = Number(raw && raw.solvedAt) > 0;
        const entry = raw ? wordById(raw.key) : null;
        const reward = solved && raw.reward && typeof raw.reward === 'object'
          && typeof raw.reward.key === 'string' && raw.reward.key
          ? {
            key: raw.reward.key,
            name: typeof raw.reward.name === 'string' ? raw.reward.name : '',
            rarity: typeof raw.reward.rarity === 'string' ? raw.reward.rarity : '',
          }
          : null;
        return {
          day: today,
          count: asks.length,
          solved,
          asks,
          word: solved && entry ? entry.word : '',
          reward,
        };
      })(),
      interruptsToday: s.interrupts || 0,
      interruptsTotal: deps.state.interruptsTotal || 0,
      streakDays: activeStreak(deps.state),
      streakRange: (() => {
        const s = deps.state.streak;
        if (!s || !s.last) return null;
        const to = new Date(s.last + 'T00:00:00');
        if (Number.isNaN(to.getTime())) return null;
        const fmt = (d) => (d.getMonth() + 1) + '/' + d.getDate();
        // 有落盘的起点就用它（真实区间）；老档没有 from 时才退回"按天数反推"
        if (s.from) {
          const from = new Date(s.from + 'T00:00:00');
          if (!Number.isNaN(from.getTime())) return { from: fmt(from), to: fmt(to) };
        }
        // 老档没有 from：只有 days===1 时能确定区间就是当天；多天且无起点则不给区间（避免造假）
        if (Number(s.days) === 1) return { from: fmt(to), to: fmt(to) };
        return null;
      })(),
      streakPrevRange: (() => {
        const p = deps.state.streak && deps.state.streak.prev;
        if (!p || typeof p !== 'object' || !p.from || !p.to) return null;
        const f = new Date(p.from + 'T00:00:00');
        const t = new Date(p.to + 'T00:00:00');
        if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return null;
        const fmt = (d) => (d.getMonth() + 1) + '/' + d.getDate();
        return { from: fmt(f), to: fmt(t) };
      })(),
      streakLast: (() => {
        const p = deps.state.streak && deps.state.streak.prev;
        if (typeof p === 'number') return p;            // 老档
        if (p && typeof p.days === 'number') return p.days;
        return (deps.state.streak && deps.state.streak.days) || 0;
      })(),   // 断签前的连续天数，用于"上次连续 N 天"
      weekRounds: agg.weekNow,
      milestones: deps.state.milestones || [],
      dayStats7: agg.d7,
      weekBeforeRounds: agg.weekPrev,
      focusTotalSec: Number(deps.state.focusTotalSec ?? 0),
      focusSec: s.focusSec,
      settings: s.settings,
      inventory: deps.state.inventory,
      unlocked: deps.state.unlocked || {},
      lastReward: deps.state.lastReward,
      lastSupervise: deps.state.lastSupervise || null,
      rewardHistory: deps.state.rewardHistory || [],
      rewardUnseen: deps.state.rewardUnseen || 0,
      lastExpired: deps.state.lastExpired || null,
      undoAbandon: s.phase === 'idle' && s.lastAbandonRemainMs > 0 ? { remainMs: s.lastAbandonRemainMs } : null,
      openAt: deps.openAt,
      openPanel: deps.openPanel,
      canteen: {
        ...deps.state.canteen,
        mood: moodView(nowMs()),
        decayMin: DECAY_MIN_PER_POINT,
        begBelow: BEG_BELOW,
        fullGuard: FULL_GUARD,
        meal: (() => {
          const c = deps.state.canteen;
          const tokens = Math.max(0, Math.min(MEAL_TOKEN_MAX, Math.round(Number(c.tokens) || 0)));
          return {
            tokens,
            max: MEAL_TOKEN_MAX,
            nextAt: nextIssueAt(new Date(), P().settings),
            issueAt: normalizeIssueAt(P().settings.mealIssueAt),
            wheel: WHEEL,
          };
        })(),
      },
      selftestAt: deps.selftestAt,
      // 直接喂的叠层计划：客户端按它算嘴心与时间轴（素材时间，秒），不自己维护第二份常量
      feedFx: deps.feedFx || null,
      lastPos: deps.lastPos,
      selftest: deps.selftest,
      debug: {
        // 构建指纹（SPEC-C2）：测试脚本拿它比对仓库文件，不一致即"测的不是这版代码"
        build: buildSnapshot(),
        // 事件流排障（M0 验收：跑一周，/debug 里能看到 22 类事件）：
        // count 是当前环长，seq 是单调序号，kinds 是见过的种类，byKind 是逐类计数。
        events: (() => {
          const evs = Array.isArray(deps.state.events) ? deps.state.events : [];
          const byKind = {};
          for (const e of evs) {
            if (!e || typeof e !== 'object' || !e.k) continue;
            const k = String(e.k);
            byKind[k] = (byKind[k] || 0) + 1;
          }
          return {
            count: evs.length,
            seq: Math.max(0, Math.floor(Number(deps.state.__eventSeq) || 0)),
            kinds: Object.keys(byKind).sort(),
            byKind,
          };
        })(),
        // 单实例权威快照（SPEC-C1）
        instance: life.snapshot(),
        clicks: {
          ...clickDiag,
          running: clickDiag.running && alive(),
          // 进程级排障：证明旧实例的清理跑没跑、还有几个长轮询在册（判定只看 life）
          life: {
            applies: diag().applies,
            ctxDisposes: diag().ctxDisposes,
            effectCleanups: diag().effectCleanups,
            pollStarts: diag().pollStarts,
            // 每个实例注册 2 个进程级兜底监听；adds-removes 持续变大 = 清理没跑（泄漏）
            listenersOwn: diag().listenerAdds - diag().listenerRemoves,
            listenersTotal: process.listenerCount('unhandledRejection'),
            menuEventsFetch: (() => {
              const w = globalThis[FETCH_WATCH];
              return w ? { hits: w.hits, lastAt: w.lastAt, samples: w.samples.slice(-2) } : null;
            })(),
            // 本进程当前到宠物端口还开着的客户端 socket 数（长轮询每条占一个）。>1 说明本进程
            // 里同时停着不止一条长轮询 —— 那就是"点击被别人读走"的来源。
            outboundSockets: (() => {
              try {
                const hs = typeof process._getActiveHandles === 'function' ? process._getActiveHandles() : [];
                return hs.filter((h) => h && h.remotePort === deps.port).length;
              } catch { return -1; }
            })(),
            pollers: Array.from(diag().pollers).map((p) => ({ id: p.id, aborted: !!p.ac.signal.aborted })),
          },
        },
      locked: !!pet.getLockHandle(),
        lastPostAt: deps.lastGuardPost,
        lastAnim: deps.lastAnimResult,
        // 编排器的真身：模式 / 当前租约 / 被谁挡住 / 最近 10 条决策。
        // moodAnim 是兼容旧排障视图的投影；想看"谁在什么时候拿到画面"看这里。
        director: deps.director ? deps.director.snapshot() : null,

        moodAnim: (() => {
          const ps = pose.snapshot();
          // 兼容投影：actionBusy 不再是独立的时间窗口，而是从编排器租约派生
          //（kind → 旧名字；剩余时间 = 租约 endsAt - now）。没有租约就是 0。
          const lease = deps.director ? deps.director.snapshot().lease : null;
          const busyName = lease
            ? ({ 'user-touch': 'pet-click', feed: 'eat', guard: 'guard', 'forced-mood': 'mood', ambient: 'ambient', work: 'work' }[lease.kind] || lease.kind)
            : '';
          const busyFor = lease ? Math.max(0, Number(lease.endsAt) - nowMs()) : 0;
          return {
            phase: ps.phase,
            code: ps.code,
            since: ps.since,
            enters: ps.enters,
            loops: ps.loops,
            lastClip: ps.lastClip,
            lastAt: ps.lastAt,
            error: ps.error,
            deferred: ps.deferred,
            lastSnap: ps.lastSnap,
            lastForeignAt: ps.lastForeignAt,
            watch: deps.moodWatchDiag,
            watchTimer: !!deps.moodWatchTimer,
            counts: moodDiagCounts,
            lastTickError: deps.lastTickError,
            lastPetError: pet.getLastPetError(),
            pose: ps.pose,
            lastPoseFail: ps.lastPoseFail,
            actionBusyFor: busyFor,
            actionBusy: { name: busyName, forMs: busyFor },
            log: ps.log,
            holdLocked: pet.isHoldLocked(),
          };
        })(),
        mutter: {
          nextAt: deps.nextMutterAt,
          hourly: Array.isArray(deps.state.canteen.mutterLog)
            ? deps.state.canteen.mutterLog.filter((t) => nowMs() - Number(t) < 3_600_000).length
            : 0,
          lastAt: Number(deps.state.canteen.lastMutterAt) || 0,
          lastText: deps.state.canteen.lastMutterText || '',
          quiet: quietHourValue(new Date(nowMs()).getHours()),
        },
      },
      // 角色档案：前端拿它找 DOM（aria-label）、拼素材 URL，换角色包时无需改前端代码
      character: (() => {
        const c = character();
        return { name: c.name, route: c.route, assetVersion: c.assetVersion, petId: pet.getPetId() || '' };
      })(),
      lastClick: deps.lastClick,
      catalog: catalogView(),
    };
  };
  return { json, readJsonBody, readBody, moodView, snapshot };
}
