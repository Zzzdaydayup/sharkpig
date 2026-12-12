/**
 * core/city-geo.js —— 100 座城市的经纬度与地图投影
 *
 * 为什么要单独一份：地图针脚必须落在真实位置上，而不是按大洲摆方块。
 * 经纬度是**近似值**（城市中心，小数点后 2 位），对一张手绘风旅行地图足够；
 * 不是导航数据，不要拿它做距离计算。
 *
 * 投影与 design/scene/build-world-map.mjs 完全一致（等距圆柱，裁到 84°N..58°S）：
 * 改这里必须同步改烘焙脚本，否则针脚会和海岸线错位。
 */

export const MAP_PROJ = Object.freeze({
  lngMin: -180,
  lngMax: 180,
  latMax: 84,
  latMin: -58,
});

/** 经纬度 → 地图上的归一化坐标（0..1，左上为原点）。 */
export function projectLL(lat, lon) {
  const { lngMin, lngMax, latMax, latMin } = MAP_PROJ;
  const x = (lon - lngMin) / (lngMax - lngMin);
  const y = (latMax - Math.max(latMin, Math.min(latMax, lat))) / (latMax - latMin);
  return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
}

/** cityId → [纬度, 经度] */
export const CITY_LL = Object.freeze({
  // 亚洲
  chengdu: [30.57, 104.07], shanghai: [31.23, 121.47], xian: [34.34, 108.94],
  kyoto: [35.01, 135.77], tokyo: [35.68, 139.69], seoul: [37.57, 126.98],
  busan: [35.18, 129.08], bangkok: [13.76, 100.5], chiangmai: [18.79, 98.99],
  hanoi: [21.03, 105.85], hoian: [15.88, 108.33], hochiminh: [10.82, 106.63],
  singapore: [1.35, 103.82], kualalumpur: [3.14, 101.69], penang: [5.41, 100.33],
  ubud: [-8.51, 115.26], yogyakarta: [-7.8, 110.36], manila: [14.6, 120.98],
  jaipur: [26.91, 75.79], colombo: [6.93, 79.86], dubai: [25.2, 55.27],
  kathmandu: [27.72, 85.32],
  // 欧洲
  lisbon: [38.72, -9.14], porto: [41.15, -8.61], seville: [37.39, -5.99],
  barcelona: [41.39, 2.17], paris: [48.86, 2.35], lyon: [45.76, 4.84],
  rome: [41.9, 12.5], florence: [43.77, 11.26], venice: [45.44, 12.32],
  vienna: [48.21, 16.37], prague: [50.08, 14.44], budapest: [47.5, 19.04],
  berlin: [52.52, 13.4], amsterdam: [52.37, 4.9], copenhagen: [55.68, 12.57],
  stockholm: [59.33, 18.07], helsinki: [60.17, 24.94], reykjavik: [64.15, -21.94],
  edinburgh: [55.95, -3.19], london: [51.51, -0.13], dublin: [53.35, -6.26],
  zurich: [47.37, 8.54], athens: [37.98, 23.73], istanbul: [41.01, 28.98],
  // 非洲
  capetown: [-33.92, 18.42], marrakech: [31.63, -7.99], fez: [34.03, -5.0],
  casablanca: [33.57, -7.59], cairo: [30.04, 31.24], luxor: [25.69, 32.64],
  nairobi: [-1.29, 36.82], zanzibar: [-6.16, 39.19], addis: [9.03, 38.74],
  lagos: [6.52, 3.38], accra: [5.6, -0.19], dakar: [14.72, -17.47],
  tunis: [36.81, 10.18], windhoek: [-22.56, 17.08],
  // 北美洲
  mexicocity: [19.43, -99.13], oaxaca: [17.07, -96.73], guanajuato: [21.02, -101.26],
  newyork: [40.71, -74.01], boston: [42.36, -71.06], chicago: [41.88, -87.63],
  sanfrancisco: [37.77, -122.42], losangeles: [34.05, -118.24], seattle: [47.61, -122.33],
  vancouver: [49.28, -123.12], montreal: [45.5, -73.57], quebec: [46.81, -71.21],
  neworleans: [29.95, -90.07], havana: [23.11, -82.37],
  // 南美洲
  lima: [-12.05, -77.04], cusco: [-13.53, -71.97], buenosaires: [-34.6, -58.38],
  rio: [-22.91, -43.17], saopaulo: [-23.55, -46.63], salvador: [-12.97, -38.5],
  bogota: [4.71, -74.07], cartagena: [10.39, -75.51], quito: [-0.18, -78.47],
  lapaz: [-16.5, -68.15], santiago: [-33.45, -70.67], valparaiso: [-33.05, -71.62],
  montevideo: [-34.9, -56.16], asuncion: [-25.26, -57.58], manaus: [-3.12, -60.02],
  ushuaia: [-54.8, -68.3],
  // 大洋洲
  melbourne: [-37.81, 144.96], sydney: [-33.87, 151.21], brisbane: [-27.47, 153.02],
  perth: [-31.95, 115.86], adelaide: [-34.93, 138.6], hobart: [-42.88, 147.33],
  auckland: [-36.85, 174.76], wellington: [-41.29, 174.78], queenstown: [-45.03, 168.66],
  suva: [-18.14, 178.44],
});

/** cityId → { x, y }（0..1）；没有经纬度的城市返回 null，调用方要能接受这一点。 */
export function cityPoint(id) {
  const ll = CITY_LL[id];
  if (!Array.isArray(ll)) return null;
  return projectLL(ll[0], ll[1]);
}
