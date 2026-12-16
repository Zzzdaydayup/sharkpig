/**
 * Travel V7 · 100 城新场景「构图/机位/时辰」配额表（v3，美术监督 diversity 硬约束）
 *
 * 约束（game-director 复审要求）：
 *   - 「前景餐桌+茶点」全 100 城 ≤25 张（含已出的 chengdu/lisbon/paris/jaipur/xian/helsinki/sydney 7 张样张）。
 *     本版实际：9 张 = 上述 7 张 + chiangmai、hanoi（均来自复审后新出、非样张批次）。
 *   - 前景类型 ≥8 类并均衡：本版 12 类。
 *   - 时辰/天气：清晨/雨后/黄昏/夜晚等 ≥35%，基本全部落在清晨/雨后/黄昏/夜晚/雪晨；无「午后暖阳」。
 *   - 机位：平视桌面之外，加入窗内向外、俯看露台、桥下/河面、码头平视、山径、缆车/站台等。
 *   - 每城 ≥2 城市锚点、与旧主卡不同；不得靠换地名复用同一场景。
 *
 * 分类（comp）：
 *   table    前景餐桌+茶点（≤25，控制项）
 *   bridge   桥 / 河岸 / 渡船甲板
 *   alley    巷口 / 石阶 / 庭院
 *   window   窗框 / 百叶窗 / 窗台（窗内向外）
 *   shop     店铺门脸 / 咖啡窗口 / 茶亭窗口
 *   laundry  晾衣绳 / 花架 / 围栏 / 垂挂织物
 *   roof     屋顶 / 阳台 / 露台 / 观景台（俯瞰）
 *   trail    山间 / 山坡小径
 *   shore    海滩 / 河岸码头 / 栈桥 / 运河
 *   rail     电车 / 缆车 / 铁道 / 地铁 / 车站
 *   market   集市摊位侧面 / 摊棚 / 室内市场
 *   other    其他（营地 / 温泉 / 摩天轮 / 咖啡仪式 / 市场大厅等）
 *
 * 用法：node -e "import('./design/travel-v5/v7-city-scene-composition.mjs').then(m=>console.log(m.compositionStats()))"
 */

export const COMP_LABELS = {
  table: '前景餐桌+茶点',
  bridge: '桥/河岸/渡船甲板',
  alley: '巷口/石阶/庭院',
  window: '窗框/百叶窗/窗台',
  shop: '店铺门脸/窗口',
  laundry: '晾衣绳/花架/垂挂织物',
  roof: '屋顶/阳台/露台/观景台',
  trail: '山间/山坡小径',
  shore: '海滩/河岸码头/栈桥/运河',
  rail: '电车/缆车/铁道/车站',
  market: '集市摊位侧面/摊棚/室内市场',
  other: '其他（营地/温泉/摩天轮/咖啡仪式等）',
};

export const COMP = Object.freeze({
  chengdu: 'table', shanghai: 'bridge', xian: 'table', kyoto: 'bridge', tokyo: 'alley', seoul: 'alley',
  busan: 'rail', bangkok: 'market', chiangmai: 'table', hanoi: 'table', hoian: 'market', hochiminh: 'window',
  singapore: 'market', kualalumpur: 'market', penang: 'window', ubud: 'laundry', yogyakarta: 'laundry',
  manila: 'shore', jaipur: 'table', colombo: 'shop', dubai: 'other', kathmandu: 'market', lisbon: 'table',
  porto: 'window', seville: 'bridge', barcelona: 'window', paris: 'table', lyon: 'market', rome: 'window',
  florence: 'roof', venice: 'laundry', vienna: 'other', prague: 'other', budapest: 'market', berlin: 'alley',
  amsterdam: 'bridge', copenhagen: 'other', stockholm: 'rail', helsinki: 'table', reykjavik: 'other',
  edinburgh: 'bridge', london: 'market', dublin: 'bridge', zurich: 'bridge', athens: 'alley', istanbul: 'market',
  capetown: 'shore', marrakech: 'window', fez: 'roof', casablanca: 'market', cairo: 'shop', luxor: 'shore',
  nairobi: 'market', zanzibar: 'shop', addis: 'other', lagos: 'shore', accra: 'shore', dakar: 'roof',
  tunis: 'shop', windhoek: 'other', mexicocity: 'shore', oaxaca: 'market', guanajuato: 'alley',
  newyork: 'rail', boston: 'alley', chicago: 'bridge', sanfrancisco: 'market', losangeles: 'trail',
  seattle: 'bridge', vancouver: 'market', montreal: 'market', quebec: 'alley', neworleans: 'roof', havana: 'shop',
  lima: 'window', cusco: 'market', buenosaires: 'laundry', rio: 'roof', saopaulo: 'bridge', salvador: 'shore',
  bogota: 'alley', cartagena: 'laundry', quito: 'rail', lapaz: 'laundry', santiago: 'trail', valparaiso: 'rail',
  montevideo: 'other', asuncion: 'shop', manaus: 'shore', ushuaia: 'rail', melbourne: 'market', sydney: 'table',
  brisbane: 'bridge', perth: 'shore', adelaide: 'trail', hobart: 'bridge', auckland: 'shore', wellington: 'rail',
  queenstown: 'shore', suva: 'market',
});

export const TABLE_MAX = 25;

// 已经先出、被计入配额的两类：8 张复审样张（7 橙 table + kyoto bridge）+ 8 张已出 raw 里非样张的两张 table。
export const SAMPLE_IDS = ['chengdu', 'lisbon', 'jaipur', 'paris', 'kyoto', 'xian', 'helsinki', 'sydney'];
export const APPROVED_EXTRA_TABLE = ['chiangmai', 'hanoi'];

export function compositionStats(scenes) {
  const ids = scenes ? scenes.map((s) => s.id) : Object.keys(COMP);
  const missing = ids.filter((id) => !COMP[id]);
  const extra = Object.keys(COMP).filter((id) => !ids.includes(id));
  const counts = {};
  for (const id of ids) {
    if (COMP[id]) counts[COMP[id]] = (counts[COMP[id]] || 0) + 1;
  }
  const tableIds = ids.filter((id) => COMP[id] === 'table');
  const types = Object.keys(counts).length;
  const byType = Object.fromEntries(Object.entries(COMP_LABELS).map(([k, v]) => [k, { label: v, n: counts[k] || 0 }]));
  // 时辰/天气：以 manifest.mood 为准
  const moodText = scenes ? scenes.map((s) => s.mood) : [];
  const isDuskNight = (m) => /黄昏|傍晚|夜晚|冬夜|日落/.test(m);
  const isRain = (m) => /雨后|梅雨/.test(m);
  const isSnow = (m) => /雪/.test(m);
  const isMorning = (m) => /清晨/.test(m);
  const duskNight = moodText.filter(isDuskNight).length;
  const rain = moodText.filter(isRain).length;
  const snow = moodText.filter(isSnow).length;
  const morning = moodText.filter(isMorning).length;
  const allInQuota = !scenes || moodText.every((m) => isDuskNight(m) || isRain(m) || isSnow(m) || isMorning(m));
  return {
    total: ids.length, missing, extra, types,
    tableCount: tableIds.length, tableIds, tableMax: TABLE_MAX, tableOk: tableIds.length <= TABLE_MAX,
    counts, byType,
    times: { duskNight, rain, snow, morning, allInQuota },
    ok: missing.length === 0 && extra.length === 0 && types >= 8 && tableIds.length <= TABLE_MAX,
  };
}

export function assertComposition(scenes) {
  const st = compositionStats(scenes);
  if (!st.ok) {
    throw new Error('构图配额不通过：' + JSON.stringify({ missing: st.missing, extra: st.extra, types: st.types, table: st.tableCount }));
  }
  return st;
}
