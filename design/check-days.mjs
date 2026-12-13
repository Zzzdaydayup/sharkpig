import { advanceDays, applyDayChoice, totalDays, dueAt, dayIndexOf } from '../core/travel-days.js';
import { emptyTravel } from '../core/travel.js';
const DAY = 86400000, t0 = 1_700_000_000_000;
const mk = (days) => ({ ...emptyTravel(), status: 'away', dest: 'kyoto', leftAt: t0, planDays: days, planMs: days * DAY });

for (const days of [1, 2, 3, 4]) {
  const rows = [];
  for (let d = 1; d <= days + 1; d++) {
    const now = t0 + (d - 1) * DAY + 1000;
    const r = advanceDays(mk(days), now);
    rows.push(`day${d}: pending=${r.travel.pending ? 'yes(' + r.travel.pending.day + ')' : 'no'} segs=${r.travel.segments.length}`);
  }
  console.log(`总天数 ${days} →`, rows.join(' | '));
}
// 抄近道把总天数压到当前天以下时，due 是否立刻成立
const base = advanceDays(mk(3), t0 + DAY + 1000).travel;
const short = applyDayChoice(base, { kind: 'shortcut' });
console.log('3天第2天抄近道 → totalDays', totalDays(short.travel), 'dueAt<=now?', dueAt(short.travel) <= t0 + DAY + 1000);
