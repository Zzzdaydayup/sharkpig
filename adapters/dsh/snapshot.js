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
import { character } from '../../lib/character.js';

export function createSnapshot(deps) {
  const {
    P, pet, pose, life, nowMs, remainMs, moodStateView, catalogView, log,
    alive, diag, buildSnapshot, FETCH_WATCH, BEG_BELOW, moodDiagCounts, clickDiag,
  } = deps;
  // 会变的值一律现读：解构会在工厂创建那一刻把值定死（state 被 /reset 换掉、actionBusyUntil 被 markAction 改）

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
      lastPos: deps.lastPos,
      selftest: deps.selftest,
      debug: {
        // 构建指纹（SPEC-C2）：测试脚本拿它比对仓库文件，不一致即"测的不是这版代码"
        build: buildSnapshot(),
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
        moodAnim: (() => {
          const ps = pose.snapshot();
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
            actionBusyFor: Math.max(0, deps.actionBusyUntil - nowMs()),
            actionBusy: { name: deps.actionBusyName || '', forMs: Math.max(0, deps.actionBusyUntil - nowMs()) },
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
      petId: pet.getPetId(),
      lastClick: deps.lastClick,
      catalog: catalogView(),
    };
  };
  return { json, readJsonBody, readBody, moodView, snapshot };
}
