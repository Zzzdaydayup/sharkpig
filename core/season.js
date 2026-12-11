/**
 * core/season.js —— 季节卡的开放月（纯规则）
 *
 * 目前每个深度城市的季节卡只在“本地春季”开放：
 *   北半球 3–5 月；南半球 9–11 月。
 * 季节卡不是奖励，是“这个季节去才有的那张卡”；非季节卡不受影响。
 */

export function seasonMonths(city) {
  const hemi = String((city && city.hemisphere) || '').toLowerCase();
  return hemi === 's' || hemi === 'south' || hemi === 'southern' ? [9, 10, 11] : [3, 4, 5];
}

export function seasonName(city) {
  const hemi = String((city && city.hemisphere) || '').toLowerCase();
  return hemi === 's' || hemi === 'south' || hemi === 'southern' ? '南半球春天' : '春天';
}

export function isSeasonOpen(city, now) {
  const month = new Date(Number(now) || Date.now()).getMonth() + 1;
  return seasonMonths(city).includes(month);
}

export function seasonLabel(city) {
  const months = seasonMonths(city);
  return seasonName(city) + ' ' + months[0] + '–' + months[months.length - 1] + ' 月';
}
