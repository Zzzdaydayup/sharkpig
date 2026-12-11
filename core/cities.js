/**
 * core/cities.js —— 100 个真实城市的数据表
 *
 * 纯数据 + 纯函数；不联网、不读文件、不调模型。
 * 每个城市：1 张签名卡（标准）或 6 张卡（深度 S）；S 另有 3 件纪念品/1 个 NPC/1 种小吃。
 * 事实/前提是内容底稿；上线前要按 WORLD-ATLAS-100 的来源表逐条核对。
 */

export const CONTINENTS = Object.freeze({
  asia: '亚洲',
  europe: '欧洲',
  africa: '非洲',
  'north-america': '北美洲',
  'south-america': '南美洲',
  oceania: '大洋洲',
});

export const CONTINENT_ORDER = Object.freeze(['asia', 'europe', 'africa', 'north-america', 'south-america', 'oceania']);

/** 12 个深度城市：额外 3 件纪念品 / 1 个 NPC / 1 种小吃。 */
export const DEEP_IDS = Object.freeze([
  'chengdu', 'kyoto', 'lisbon', 'istanbul', 'capetown', 'marrakech',
  'mexicocity', 'newyork', 'lima', 'rio', 'melbourne', 'sydney',
]);

const NPC = Object.freeze({
  chengdu: '外婆',
  kyoto: '茶屋老板',
  lisbon: '电车猫',
  istanbul: '渡轮售票员',
  capetown: '码头渔夫',
  marrakech: '香料摊主',
  mexicocity: '市场阿姨',
  newyork: '书店老板',
  lima: '渔夫',
  rio: '海滩小贩',
  melbourne: '咖啡师',
  sydney: '渡轮船长',
});

const SNACK = Object.freeze({
  chengdu: '蛋烘糕',
  kyoto: '抹茶团子',
  lisbon: '蛋挞',
  istanbul: '芝麻圈',
  capetown: '烤玉米',
  marrakech: '烤杏仁',
  mexicocity: '玉米饼',
  newyork: '披萨',
  lima: '大玉米',
  rio: '芝士面包球',
  melbourne: '拉明顿蛋糕',
  sydney: '帕夫洛娃',
});

/**
 * 行：id, 名字, 国家/地区, 大洲, tier, 层级, IANA 时区, 半球, 三个锚点, 一条见闻, 一个前提
 * tier 只用于“旅行层级”门禁；S/标准决定内容量。
 */
const RAW = [
  // ── 亚洲 22 ──────────────────────────────────────────────────────────────
  ['chengdu', '成都', '中国', 'asia', 1, 'S', 'Asia/Shanghai', 'north', ['茶馆', '青城山', '外婆'], '成都的茶馆可以坐一下午。', '外婆托它带一道菜，但菜市场收摊了。'],
  ['shanghai', '上海', '中国', 'asia', 1, 'std', 'Asia/Shanghai', 'north', ['弄堂', '生煎', '外滩'], '上海的弄堂口常有生煎摊。', '弄堂口的生煎要排队。'],
  ['xian', '西安', '中国', 'asia', 2, 'std', 'Asia/Shanghai', 'north', ['城墙', '面食', '碑林'], '西安的城墙可以骑车绕一圈。', '城墙上的风很大。'],
  ['kyoto', '京都', '日本', 'asia', 1, 'S', 'Asia/Tokyo', 'north', ['茶屋', '鸭川', '雨'], '京都的鸭川边上有人等雨。', '茶屋打烊了，伞还没还。'],
  ['tokyo', '东京', '日本', 'asia', 2, 'std', 'Asia/Tokyo', 'north', ['地铁', '书店', '便利店'], '东京的地铁站里有很多书店。', '地铁末班要开了。'],
  ['seoul', '首尔', '韩国', 'asia', 1, 'std', 'Asia/Seoul', 'north', ['宫', '咖啡', '夜市'], '首尔的夜市会开到很晚。', '夜市快收摊了。'],
  ['busan', '釜山', '韩国', 'asia', 2, 'std', 'Asia/Seoul', 'north', ['海', '鱼市', '山坡'], '釜山的鱼市早上最热闹。', '鱼市的地面很湿。'],
  ['bangkok', '曼谷', '泰国', 'asia', 1, 'std', 'Asia/Bangkok', 'north', ['河', '市场', '寺庙'], '曼谷的河上有公交船。', '公交船要开了。'],
  ['chiangmai', '清迈', '泰国', 'asia', 2, 'std', 'Asia/Bangkok', 'north', ['古城', '咖啡', '山'], '清迈的古城被护城河围着。', '护城河边的雨停了。'],
  ['hanoi', '河内', '越南', 'asia', 2, 'std', 'Asia/Ho_Chi_Minh', 'north', ['老城', '米粉', '湖'], '河内的老城街道按行业命名。', '米粉摊要收摊了。'],
  ['hoian', '会安', '越南', 'asia', 2, 'std', 'Asia/Ho_Chi_Minh', 'north', ['灯笼', '河', '裁缝'], '会安的灯笼傍晚亮起来。', '灯笼还没点上。'],
  ['hochiminh', '胡志明市', '越南', 'asia', 2, 'std', 'Asia/Ho_Chi_Minh', 'north', ['摩托', '咖啡', '市场'], '胡志明市的摩托比汽车多。', '过马路要等摩托少一点。'],
  ['singapore', '新加坡', '新加坡', 'asia', 1, 'std', 'Asia/Singapore', 'north', ['组屋', '熟食中心', '雨'], '新加坡的熟食中心有很多摊位。', '熟食中心快打烊了。'],
  ['kualalumpur', '吉隆坡', '马来西亚', 'asia', 2, 'std', 'Asia/Kuala_Lumpur', 'north', ['双子塔', '夜市', '雨'], '吉隆坡的夜市在傍晚开摊。', '夜市刚开，雨也来了。'],
  ['penang', '槟城', '马来西亚', 'asia', 2, 'std', 'Asia/Kuala_Lumpur', 'north', ['骑楼', '小吃', '海'], '槟城的骑楼底下有小吃摊。', '骑楼下躲雨的人很多。'],
  ['ubud', '乌布', '印度尼西亚', 'asia', 2, 'std', 'Asia/Makassar', 'south', ['稻田', '庙', '猴'], '乌布的稻田在雨季更绿。', '稻田边的路很滑。'],
  ['yogyakarta', '日惹', '印度尼西亚', 'asia', 2, 'std', 'Asia/Jakarta', 'south', ['婆罗浮屠', '蜡染', '街'], '日惹的婆罗浮屠在日出时很多人。', '天还没亮就要出发。'],
  ['manila', '马尼拉', '菲律宾', 'asia', 2, 'std', 'Asia/Manila', 'north', ['吉普尼', '市场', '湾'], '马尼拉的吉普尼是改装的小巴。', '吉普尼挤不上去。'],
  ['jaipur', '斋浦尔', '印度', 'asia', 2, 'std', 'Asia/Kolkata', 'north', ['粉城', '风宫', '集市'], '斋浦尔的老城被刷成粉色。', '集市里太吵了。'],
  ['colombo', '科伦坡', '斯里兰卡', 'asia', 2, 'std', 'Asia/Colombo', 'north', ['海', '火车', '茶'], '科伦坡的海边火车很挤。', '火车门边站满了人。'],
  ['dubai', '迪拜', '阿联酋', 'asia', 3, 'std', 'Asia/Dubai', 'north', ['沙漠', '塔', '市场'], '迪拜的沙漠里晚上能看到星星。', '沙漠的晚上有点冷。'],
  ['kathmandu', '加德满都', '尼泊尔', 'asia', 3, 'std', 'Asia/Kathmandu', 'north', ['庙', '山', '街'], '加德满都的庙和商店挤在一条街。', '街上的人太多了。'],

  // ── 欧洲 24 ──────────────────────────────────────────────────────────────
  ['lisbon', '里斯本', '葡萄牙', 'europe', 1, 'S', 'Europe/Lisbon', 'north', ['电车', '瓷砖', '蛋挞'], '里斯本的 28 路电车穿过老城。', '末班电车要开了，猫还在站台。'],
  ['porto', '波尔图', '葡萄牙', 'europe', 2, 'std', 'Europe/Lisbon', 'north', ['河', '桥', '书店'], '波尔图的河上有几座铁桥。', '桥上的风很大。'],
  ['seville', '塞维利亚', '西班牙', 'europe', 2, 'std', 'Europe/Madrid', 'north', ['橙树', '瓷砖', '弗拉门戈'], '塞维利亚的街上种着橙树。', '橙树的花落了一地。'],
  ['barcelona', '巴塞罗那', '西班牙', 'europe', 2, 'std', 'Europe/Madrid', 'north', ['高迪', '市场', '海'], '巴塞罗那的市场早上开得早。', '市场快收摊了。'],
  ['paris', '巴黎', '法国', 'europe', 2, 'std', 'Europe/Paris', 'north', ['河', '书店', '面包'], '巴黎的河边有很多旧书摊。', '书摊要收了。'],
  ['lyon', '里昂', '法国', 'europe', 3, 'std', 'Europe/Paris', 'north', ['河', '壁画', '市场'], '里昂的墙上画着壁画。', '壁画前面有人在拍照。'],
  ['rome', '罗马', '意大利', 'europe', 3, 'std', 'Europe/Rome', 'north', ['石', '喷泉', '咖啡'], '罗马的喷泉边总有人坐着。', '喷泉边没有空位。'],
  ['florence', '佛罗伦萨', '意大利', 'europe', 3, 'std', 'Europe/Rome', 'north', ['河', '穹顶', '皮具'], '佛罗伦萨的穹顶要爬很多台阶。', '台阶上人很多。'],
  ['venice', '威尼斯', '意大利', 'europe', 3, 'std', 'Europe/Rome', 'north', ['水', '桥', '玻璃'], '威尼斯的小巷尽头常常是水。', '小巷的水涨上来了。'],
  ['vienna', '维也纳', '奥地利', 'europe', 3, 'std', 'Europe/Vienna', 'north', ['咖啡馆', '宫', '河'], '维也纳的咖啡馆可以坐很久。', '咖啡馆要打烊了。'],
  ['prague', '布拉格', '捷克', 'europe', 3, 'std', 'Europe/Prague', 'north', ['桥', '城堡', '木偶'], '布拉格的桥上有卖艺的人。', '桥上的人太多了。'],
  ['budapest', '布达佩斯', '匈牙利', 'europe', 3, 'std', 'Europe/Budapest', 'north', ['河', '浴场', '市场'], '布达佩斯的浴场有露天池。', '浴场快关门了。'],
  ['berlin', '柏林', '德国', 'europe', 3, 'std', 'Europe/Berlin', 'north', ['墙', '博物馆', '街区'], '柏林的地铁站保留着旧站台。', '地铁站的风很大。'],
  ['amsterdam', '阿姆斯特丹', '荷兰', 'europe', 3, 'std', 'Europe/Amsterdam', 'north', ['运河', '自行车', '市场'], '阿姆斯特丹的运河边停满自行车。', '自行车挡住了路。'],
  ['copenhagen', '哥本哈根', '丹麦', 'europe', 3, 'std', 'Europe/Copenhagen', 'north', ['港', '自行车', '设计'], '哥本哈根的港口可以游泳。', '港口的水有点凉。'],
  ['stockholm', '斯德哥尔摩', '瑞典', 'europe', 3, 'std', 'Europe/Stockholm', 'north', ['岛', '地铁', '设计'], '斯德哥尔摩的地铁站像山洞。', '地铁站里很安静。'],
  ['helsinki', '赫尔辛基', '芬兰', 'europe', 4, 'std', 'Europe/Helsinki', 'north', ['港', '设计', '桑拿'], '赫尔辛基的码头有渡轮。', '渡轮要开了。'],
  ['reykjavik', '雷克雅未克', '冰岛', 'europe', 3, 'std', 'Atlantic/Reykjavik', 'north', ['极光', '温泉', '海'], '雷克雅未克的冬天有极光。', '云太厚，看不到极光。'],
  ['edinburgh', '爱丁堡', '英国', 'europe', 3, 'std', 'Europe/London', 'north', ['城堡', '山', '书店'], '爱丁堡的城堡建在山上。', '山上的风很大。'],
  ['london', '伦敦', '英国', 'europe', 3, 'std', 'Europe/London', 'north', ['河', '市场', '地铁'], '伦敦的市场里什么都有。', '市场快收摊了。'],
  ['dublin', '都柏林', '爱尔兰', 'europe', 3, 'std', 'Europe/Dublin', 'north', ['河', '书店', '公园'], '都柏林的公园里有很多鸽子。', '鸽子把面包抢走了。'],
  ['zurich', '苏黎世', '瑞士', 'europe', 3, 'std', 'Europe/Zurich', 'north', ['湖', '山', '电车'], '苏黎世的湖上有天鹅。', '天鹅游到岸边了。'],
  ['athens', '雅典', '希腊', 'europe', 4, 'std', 'Europe/Athens', 'north', ['石', '市场', '海'], '雅典的石头在太阳下很烫。', '石头烫得站不住。'],
  ['istanbul', '伊斯坦布尔', '土耳其', 'europe', 2, 'S', 'Europe/Istanbul', 'north', ['渡轮', '猫', '市场'], '伊斯坦布尔的渡轮在两岸之间来回。', '渡轮末班要开了，猫上了船。'],

  // ── 非洲 14 ──────────────────────────────────────────────────────────────
  ['capetown', '开普敦', '南非', 'africa', 1, 'S', 'Africa/Johannesburg', 'south', ['桌山', '企鹅', '码头'], '开普敦的桌山常被云盖住。', '风太大，企鹅的帽子飞了。'],
  ['marrakech', '马拉喀什', '摩洛哥', 'africa', 2, 'S', 'Africa/Casablanca', 'north', ['市场', '花园', '香料'], '马拉喀什的市场里香料堆成小山。', '市场收摊了，香料还没买。'],
  ['fez', '非斯', '摩洛哥', 'africa', 3, 'std', 'Africa/Casablanca', 'north', ['老城', '门', '香料'], '非斯的老城有很多门。', '老城的门太多了，找不到出口。'],
  ['casablanca', '卡萨布兰卡', '摩洛哥', 'africa', 3, 'std', 'Africa/Casablanca', 'north', ['海', '市场', '电影'], '卡萨布兰卡的海边有很大的市场。', '海边的风把帽子吹走了。'],
  ['cairo', '开罗', '埃及', 'africa', 3, 'std', 'Africa/Cairo', 'north', ['河', '市场', '金字塔'], '开罗的河上有帆船。', '帆船要回岸了。'],
  ['luxor', '卢克索', '埃及', 'africa', 3, 'std', 'Africa/Cairo', 'north', ['河', '神庙', '热气球'], '卢克索的热气球在清晨起飞。', '热气球要升空了。'],
  ['nairobi', '内罗毕', '肯尼亚', 'africa', 3, 'std', 'Africa/Nairobi', 'south', ['公园', '市场', '咖啡'], '内罗毕的公园里能看到长颈鹿。', '长颈鹿走到路中间了。'],
  ['zanzibar', '桑给巴尔', '坦桑尼亚', 'africa', 3, 'std', 'Africa/Dar_es_Salaam', 'south', ['海', '香料', '老城'], '桑给巴尔的海边有香料摊。', '香料摊要收了。'],
  ['addis', '亚的斯亚贝巴', '埃塞俄比亚', 'africa', 3, 'std', 'Africa/Addis_Ababa', 'north', ['高原', '咖啡', '市场'], '亚的斯亚贝巴的咖啡要慢慢煮。', '咖啡还没煮好。'],
  ['lagos', '拉各斯', '尼日利亚', 'africa', 3, 'std', 'Africa/Lagos', 'north', ['海', '音乐', '市场'], '拉各斯的市场很吵。', '市场里太吵了。'],
  ['accra', '阿克拉', '加纳', 'africa', 3, 'std', 'Africa/Accra', 'north', ['海', '市场', '音乐'], '阿克拉的海边有渔村。', '渔村的孩子在踢球。'],
  ['dakar', '达喀尔', '塞内加尔', 'africa', 3, 'std', 'Africa/Dakar', 'north', ['海', '音乐', '市场'], '达喀尔的海边有音乐。', '海边的鼓声很响。'],
  ['tunis', '突尼斯', '突尼斯', 'africa', 4, 'std', 'Africa/Tunis', 'north', ['老城', '海', '蓝白'], '突尼斯的老城是蓝白色的。', '老城的门要关了。'],
  ['windhoek', '温得和克', '纳米比亚', 'africa', 4, 'std', 'Africa/Windhoek', 'south', ['沙漠', '市场', '星空'], '温得和克的晚上能看到很多星星。', '星星太亮，忘了时间。'],

  // ── 北美洲 14 ────────────────────────────────────────────────────────────
  ['mexicocity', '墨西哥城', '墨西哥', 'north-america', 1, 'S', 'America/Mexico_City', 'north', ['市场', '壁画', '玉米'], '墨西哥城的玉米饼摊到处都是。', '市场要收摊了，玉米还没买。'],
  ['oaxaca', '瓦哈卡', '墨西哥', 'north-america', 4, 'std', 'America/Mexico_City', 'north', ['市场', '陶', '玉米'], '瓦哈卡的市场里有陶器。', '陶器摊要收了。'],
  ['guanajuato', '瓜纳华托', '墨西哥', 'north-america', 4, 'std', 'America/Mexico_City', 'north', ['山城', '色彩', '地下街'], '瓜纳华托的房子是彩色的。', '地下街的入口很难找。'],
  ['newyork', '纽约', '美国', 'north-america', 4, 'S', 'America/New_York', 'north', ['地铁', '书店', '披萨'], '纽约的地铁站里有卖艺的人。', '地铁末班要开了。'],
  ['boston', '波士顿', '美国', 'north-america', 4, 'std', 'America/New_York', 'north', ['港', '砖楼', '书店'], '波士顿的砖楼沿着港口。', '港口的风很大。'],
  ['chicago', '芝加哥', '美国', 'north-america', 4, 'std', 'America/Chicago', 'north', ['湖', '建筑', '热狗'], '芝加哥的湖像海。', '湖边的风很大。'],
  ['sanfrancisco', '旧金山', '美国', 'north-america', 4, 'std', 'America/Los_Angeles', 'north', ['坡', '桥', '雾'], '旧金山的雾会从桥下过来。', '雾太大，看不见桥。'],
  ['losangeles', '洛杉矶', '美国', 'north-america', 4, 'std', 'America/Los_Angeles', 'north', ['海', '山', '电影'], '洛杉矶的海边有棕榈树。', '海边的日落很快。'],
  ['seattle', '西雅图', '美国', 'north-america', 4, 'std', 'America/Los_Angeles', 'north', ['海', '咖啡', '市场'], '西雅图的咖啡店早上排长队。', '咖啡店排了很长的队。'],
  ['vancouver', '温哥华', '加拿大', 'north-america', 4, 'std', 'America/Vancouver', 'north', ['海', '山', '市场'], '温哥华的海边能看到山。', '海边的风很凉。'],
  ['montreal', '蒙特利尔', '加拿大', 'north-america', 4, 'std', 'America/Toronto', 'north', ['山', '街区', '面包'], '蒙特利尔的地铁站在地下。', '地铁站里很暖。'],
  ['quebec', '魁北克城', '加拿大', 'north-america', 4, 'std', 'America/Toronto', 'north', ['城墙', '雪', '河'], '魁北克城的城墙还在。', '城墙上的雪很厚。'],
  ['neworleans', '新奥尔良', '美国', 'north-america', 4, 'std', 'America/Chicago', 'north', ['河', '音乐', '市场'], '新奥尔良的街上有人吹号。', '号声从街角传来。'],
  ['havana', '哈瓦那', '古巴', 'north-america', 4, 'std', 'America/Havana', 'north', ['海', '老城', '音乐'], '哈瓦那的老城有彩色的墙。', '老城的墙在掉漆。'],

  // ── 南美洲 16 ────────────────────────────────────────────────────────────
  ['lima', '利马', '秘鲁', 'south-america', 3, 'S', 'America/Lima', 'south', ['雾', '海', '大玉米'], '利马的海边常常有雾。', '雾太大，渔船还没回。'],
  ['cusco', '库斯科', '秘鲁', 'south-america', 4, 'std', 'America/Lima', 'south', ['山', '石', '市场'], '库斯科的石头墙很整齐。', '石墙边有人在卖东西。'],
  ['buenosaires', '布宜诺斯艾利斯', '阿根廷', 'south-america', 4, 'std', 'America/Argentina/Buenos_Aires', 'south', ['书店', '探戈', '市场'], '布宜诺斯艾利斯的书店开在剧院里。', '书店要关门了。'],
  ['rio', '里约热内卢', '巴西', 'south-america', 3, 'S', 'America/Sao_Paulo', 'south', ['海', '山', '音乐'], '里约的山从城市里长出来。', '雨太大，海滩收了。'],
  ['saopaulo', '圣保罗', '巴西', 'south-america', 4, 'std', 'America/Sao_Paulo', 'south', ['市场', '壁画', '咖啡'], '圣保罗的墙上有很多壁画。', '壁画前面在施工。'],
  ['salvador', '萨尔瓦多', '巴西', 'south-america', 4, 'std', 'America/Bahia', 'south', ['老城', '海', '音乐'], '萨尔瓦多的老城是彩色的。', '老城的鼓声很响。'],
  ['bogota', '波哥大', '哥伦比亚', 'south-america', 4, 'std', 'America/Bogota', 'north', ['山', '市场', '咖啡'], '波哥大的山在城的东边。', '山上的云压得很低。'],
  ['cartagena', '卡塔赫纳', '哥伦比亚', 'south-america', 4, 'std', 'America/Bogota', 'north', ['城墙', '海', '色彩'], '卡塔赫纳的城墙围着老城。', '城墙上的风很大。'],
  ['quito', '基多', '厄瓜多尔', 'south-america', 4, 'std', 'America/Guayaquil', 'south', ['山', '老城', '市场'], '基多的老城在山坡上。', '山坡的台阶很陡。'],
  ['lapaz', '拉巴斯', '玻利维亚', 'south-america', 4, 'std', 'America/La_Paz', 'south', ['高原', '缆车', '市场'], '拉巴斯的缆车是交通工具。', '缆车排队的人很多。'],
  ['santiago', '圣地亚哥', '智利', 'south-america', 4, 'std', 'America/Santiago', 'south', ['山', '市场', '地铁'], '圣地亚哥的东边是安第斯山。', '山上的雪很清楚。'],
  ['valparaiso', '瓦尔帕莱索', '智利', 'south-america', 4, 'std', 'America/Santiago', 'south', ['坡', '壁画', '海'], '瓦尔帕莱索的房子挂在坡上。', '坡太陡，走不动了。'],
  ['montevideo', '蒙得维的亚', '乌拉圭', 'south-america', 4, 'std', 'America/Montevideo', 'south', ['海', '市场', '河'], '蒙得维的亚的海边有条长路。', '海边的风很大。'],
  ['asuncion', '亚松森', '巴拉圭', 'south-america', 4, 'std', 'America/Asuncion', 'south', ['河', '市场', '热'], '亚松森的夏天很热。', '热得不想走路。'],
  ['manaus', '马瑙斯', '巴西', 'south-america', 4, 'std', 'America/Manaus', 'south', ['河', '雨林', '市场'], '马瑙斯在雨林中间。', '雨林的雨说下就下。'],
  ['ushuaia', '乌斯怀亚', '阿根廷', 'south-america', 4, 'std', 'America/Argentina/Ushuaia', 'south', ['海', '山', '世界尽头'], '乌斯怀亚是去南极的最后一站。', '海边的风冷得刺骨。'],

  // ── 大洋洲 10 ────────────────────────────────────────────────────────────
  ['melbourne', '墨尔本', '澳大利亚', 'oceania', 1, 'S', 'Australia/Melbourne', 'south', ['巷子', '咖啡', '电车'], '墨尔本的巷子里有咖啡店。', '咖啡店打烊了，杯子还没还。'],
  ['sydney', '悉尼', '澳大利亚', 'oceania', 4, 'S', 'Australia/Sydney', 'south', ['港', '桥', '海'], '悉尼的渡轮从桥下过。', '渡轮末班要开了。'],
  ['brisbane', '布里斯班', '澳大利亚', 'oceania', 4, 'std', 'Australia/Brisbane', 'south', ['河', '市场', '海'], '布里斯班的河上有很多桥。', '河边的风很凉。'],
  ['perth', '珀斯', '澳大利亚', 'oceania', 4, 'std', 'Australia/Perth', 'south', ['海', '公园', '日落'], '珀斯的日落在海边。', '太阳快落到海里了。'],
  ['adelaide', '阿德莱德', '澳大利亚', 'oceania', 4, 'std', 'Australia/Adelaide', 'south', ['市场', '公园', '海'], '阿德莱德的市场有好多摊。', '市场要收摊了。'],
  ['hobart', '霍巴特', '澳大利亚', 'oceania', 4, 'std', 'Australia/Hobart', 'south', ['山', '港', '市场'], '霍巴特的港口有帆船。', '港口的帆船回来了。'],
  ['auckland', '奥克兰', '新西兰', 'oceania', 4, 'std', 'Pacific/Auckland', 'south', ['港', '火山', '市场'], '奥克兰的港口有火山。', '火山上的风很大。'],
  ['wellington', '惠灵顿', '新西兰', 'oceania', 4, 'std', 'Pacific/Auckland', 'south', ['港', '咖啡', '风'], '惠灵顿的风很大。', '风把伞吹翻了。'],
  ['queenstown', '皇后镇', '新西兰', 'oceania', 4, 'std', 'Pacific/Auckland', 'south', ['湖', '山', '缆车'], '皇后镇的湖是蓝的。', '缆车要排队。'],
  ['suva', '苏瓦', '斐济', 'oceania', 4, 'std', 'Pacific/Fiji', 'south', ['海', '市场', '雨'], '苏瓦的雨说下就下。', '雨把市场淋湿了。'],
];

function makeCards(row) {
  const [id, name, country, continent, tier, depth, tz, hemi, tags, fact] = row;
  const deep = depth === 'S';
  const scenes = deep ? [tags[0], tags[1], tags[2], '雨天', '傍晚', '季节'] : [tags[0]];
  return scenes.map((scene, i) => ({
    id: deep ? id + '-' + (i < 5 ? i + 1 : 'season') : id + '-1',
    cityId: id,
    cityName: name,
    country,
    continent,
    tier,
    deep,
    scene,
    title: scene + ' · ' + name,
    // 正面只给“配方名”，客户端用程序化 SVG 画；不做 100 套手绘图。
    sceneKey: deep ? ['street', 'water', 'market', 'rain', 'sunset', 'season'][i] : 'street',
    fact,
    season: deep && i === 5,
    index: i,
  }));
}

function makeSouvenirs(row) {
  const [id, name, , , , depth] = row;
  if (depth !== 'S') return [];
  return [
    { id: id + '-ticket', cityId: id, name: '车票', kind: 'ticket' },
    { id: id + '-postcard', cityId: id, name: '明信片', kind: 'postcard' },
    { id: id + '-magnet', cityId: id, name: '冰箱贴', kind: 'magnet' },
  ];
}

const cities = RAW.map((row, idx) => {
  const [id, name, country, continent, tier, depth, tz, hemi, tags, fact, premise] = row;
  const deep = depth === 'S';
  const cards = makeCards(row);
  const facts = deep
    ? [fact, tags[0] + '和' + tags[1] + '都在' + name + '。', tags[2] + '是' + name + '常见的。']
    : [fact];
  const premises = deep
    ? [premise, tags[0] + '那边出了点小事。', tags[1] + '还开着吗？']
    : [premise];
  return {
    id, name, country, continent, tier, deep, tz, hemisphere: hemi,
    tags: tags.slice(0, 3),
    facts, premises, cards,
    souvenirs: makeSouvenirs(row),
    npc: deep ? { id: id + '-local', name: NPC[id] || '本地人' } : null,
    snack: deep ? { id: id + '-snack', name: SNACK[id] || '当地小吃' } : null,
    palette: ['#5f7a62', '#8a5a2b', '#c9403a'],
    order: idx,
  };
});

export const CITY_LIST = Object.freeze(cities);
export const CITY_BY_ID = Object.freeze(Object.fromEntries(cities.map((c) => [c.id, c])));
export const CITY_BY_CARD = Object.freeze(Object.fromEntries(cities.flatMap((c) => c.cards.map((k) => [k.id, c]))));
export const CITY_COUNT = cities.length;
export const DEEP_CITIES = Object.freeze(cities.filter((c) => c.deep));
export const CARD_COUNT = cities.reduce((n, c) => n + c.cards.length, 0);
export const SOUVENIR_COUNT = cities.reduce((n, c) => n + c.souvenirs.length, 0);

export function cityById(id) {
  return CITY_BY_ID[String(id || '')] || null;
}

export function citiesInContinent(key) {
  return cities.filter((c) => c.continent === key);
}

export function continentLabel(key) {
  return CONTINENTS[key] || '世界';
}

export function cardById(id) {
  return CITY_BY_CARD[String(id || '')] && CITY_BY_CARD[String(id || '')].cards.find((k) => k.id === id) || null;
}

export function cardsOwnedIn(cityId, owned) {
  const c = cityById(cityId);
  if (!c) return 0;
  const o = owned && typeof owned === 'object' ? owned : {};
  return c.cards.filter((k) => o[k.id]).length;
}

export function cityPageDone(cityId, owned) {
  const c = cityById(cityId);
  if (!c) return false;
  return cardsOwnedIn(cityId, owned) >= c.cards.length;
}
