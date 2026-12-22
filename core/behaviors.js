/**
 * Ambient behavior catalog.
 *
 * This module is data only. Adding a behavior means adding one row here; the
 * life core reads the table and does not hold behavior-specific branches beyond
 * the generic fallback duration.
 *
 * `minIdleMs` gates how long the pet must have been continuously idle.
 * `cooldownMs` is applied after the behavior's action ends. The life state has
 * no extra bookkeeping field, so the idle action's `until` value carries the
 * end of the current cooldown window.
 *
 * R6-A（2026-12-05）：新增 5 条短间隔小动作。此前只有 stretch(30min) 与
 * wander(10min)，一个工作日的空闲里几乎看不到它自己找事；现在 25–45s 的空闲
 * 就可能触发一次 2–3s 的小动作，动作之间仍由 cooldown 与权重控制，不刷屏。
 * （lookup/hop 原 55/75s，P1-1 起与 pat 一起对齐到 45s，见文末。）
 *
 * 2026-12-23 桌面漫步（需求 1）：`roam: true` 的行不再用 `minIdleMs` 参与空闲
 * 抽签——短动作每演完一次就把 idle.startedAt 重置，旧 wander 的 10 分钟门槛永远
 * 等不到（实测连续模拟 1 小时，walk 0 次）。现在 life.js 用 `roamReadyAt` 这口
 * 「漫步就绪钟」调度：到点后下一拍 ambient 只在 roam 行里按 weight 抽，小动作抢
 * 不走。五段移动素材（图集同名 action）：walk=移动-赶路、移动-小跑、移动-摇摆走、
 * 移动-滑行、移动-蹦跳前进；转向-原地转一圈 作为偶尔的原地小插曲也归在 roam 里。
 * 真实移动时长由 life.js 的 ROAM_SPEED（对齐 88-world-stage 的 V5W_MOVE_SPEED）
 * 按距离折算，这里的 weight 只决定「哪一段」更常被抽到。
 *
 * 2026-12-23 验收 P1-1：roam 结束后的首个 ambient 机会恰是 idleFor=45s（roam 冷却
 * 45s），随后 roamReadyAt 又到点、只许 roam 族——minIdle 55/75s 的 lookup/hop
 * 永远轮不到（15min×10 连续模拟 0 次）。现在 lookup/hop 的 minIdleMs 也调到 45s，
 * 和 scratch/shake/pat 同一个按 weight 抽的池子竞争；lookup/hop 的 cooldownMs
 * 从 75/120 缩到 60，避免抽中一次就把下一次 roam 拖晚，保住 15min≈8 次的活跃度。
 */
export const BEHAVIORS = Object.freeze([
  Object.freeze({
    id: 'scratch',
    action: 'scratch',
    weight: 2,
    minIdleMs: 25 * 1000,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'shake',
    action: 'shake',
    weight: 2,
    minIdleMs: 35 * 1000,
    cooldownMs: 55 * 1000,
  }),
  Object.freeze({
    id: 'pat',
    action: 'pat',
    weight: 2,
    minIdleMs: 45 * 1000,
    cooldownMs: 65 * 1000,
  }),
  Object.freeze({
    id: 'lookup',
    action: 'lookup',
    weight: 2,
    // P1-1：45s —— 和 pat 一样赶得上 roam 后首拍（idleFor=45s）的抽签；原 55s 永远等到。
    minIdleMs: 45 * 1000,
    cooldownMs: 60 * 1000,
  }),
  Object.freeze({
    id: 'hop',
    action: 'hop',
    weight: 1,
    // P1-1：45s（原 75s）；cooldownMs 60s（原 120s）——同池后 hop 会拉长 roam 周期。
    minIdleMs: 45 * 1000,
    cooldownMs: 60 * 1000,
  }),
  Object.freeze({
    id: 'stretch',
    action: 'stretch',
    weight: 3,
    minIdleMs: 30 * 60 * 1000,
    cooldownMs: 10 * 60 * 1000,
  }),
  // ── 桌面漫步族（roam: true）────────────────────────────────────────────
  // weight：walk / 小跑 更常出现（赶路是基础步、小跑覆盖长距离）；摇摆走/滑行/
  // 蹦跳前进/原地转圈是点缀。cooldownMs 是 roam 结束后的统一 ambient 冷却，
  // 决定两次自主动作至少隔多久。
  Object.freeze({
    id: 'wander',
    action: 'walk',
    roam: true,
    weight: 3,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'roam-trot',
    action: '移动-小跑',
    roam: true,
    weight: 3,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'roam-sway',
    action: '移动-摇摆走',
    roam: true,
    weight: 2,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'roam-slide',
    action: '移动-滑行',
    roam: true,
    weight: 2,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'roam-hop',
    action: '移动-蹦跳前进',
    roam: true,
    weight: 2,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'roam-spin',
    action: '转向-原地转一圈',
    roam: true,
    weight: 1,
    cooldownMs: 45 * 1000,
  }),
]);
