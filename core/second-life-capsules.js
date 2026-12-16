/**
 * core/second-life-capsules.js —— Travel V5 扭蛋机 + V7 旅装新系列：64 只小生灵 / 小物 / 贴纸（TRAVEL-V5 §3.4 / §6.1 + v7-charms-manifest）
 *
 * 这是 V5 的新收藏层（V7 扩充旅装新系列）：64 只原创小生灵（16 SSR 小生灵 + 24 SR 小物 + 24 R 小贴纸），
 * 不再复用城市照片 / 朋友头像 / 物件图。旧 gacha（132 张卡）数据保留不动；两者共享同一罐邮票
 * （`secondLife.gacha.stamps`），本模块只负责新扭蛋的规则、状态清洗与纯抽卡。
 *
 * 纯函数：不读时钟（now 由调用方传入）、不写文件、不用全局随机（seed 由宿主生成后传入）；
 * 同一个 (capsules, stamps, count, now, seed) 永远得到同一个结果，便于测试重放。
 *
 * 规则与旧 gacha 完全一致（同一组数字，见 CAPSULE_RULES）：
 *   - 基础概率 SSR 3% / SR 17% / R 80%；
 *   - SR+ 10 抽硬保底（srPity 0..9；第 10 抽必 SR+，SSR 仍按基础 3% 判）；
 *   - SSR 60 抽硬保底（ssrPity 0..59；第 60 抽必 SSR，优先于 SR+ 保底）；
 *   - 本期 UP 小生灵：16 只 SSR 里每 7 天（epoch 桶）轮换一只；未大保底时 SSR 50% 当期 / 50% 其它 15 只；
 *     歪了 `guaranteed=true`，下一只 SSR 必为当期；只有抽到当期才清除；跨周/跨会话延续；
 *     16 只 SSR 始终在池中，不是限定；
 *   - 启程保底：账号累计前 10 抽内必出至少 1 张 SSR（`capsules.pulls === 9 && ssrPity >= 9` → 强制 SSR；
 *     前 9 抽已出 SSR 则 ssrPity<9 不额外强塞；pulls>=10 不生效）；
 *   - 十连 = 连续 10 次单抽（同 seed 逐张等价），必含 ≥1 张 SR+，不绕过/不重置 SSR 保底；
 *   - 重复换邮票：R +1 / SR +3 / SSR +10（实际入账，9999 上限）；卡片保留 ×N；
 *   - 单抽 1 / 十连 10；无充值 / 每日任务 / 限时 / 排行。
 *
 * 状态 `state.secondLife.capsules = { pulls, srPity, ssrPity, guaranteed, owned, welcome }`：
 *   - 没有 `stamps`：邮票统一是 `state.secondLife.gacha.stamps`，视图 `capsules.stamps` 只是镜像；
 *   - `owned`：`{ charmId: 获得次数(×N) }`；`welcome:true` = 开张 10 张的结清标记（仅存状态，不投影）；
 *   - 迁移：`capsules` 缺失且旧 `gacha` 对象存在（老玩家首次进入 V5）→ 初始化 capsules 并给
 *     `gacha.stamps += 10`（开张邮票，仅一次）；已有 capsules 不重送；由 core/second-life.js 的
 *     normalizeSecondLife 执行（本模块只提供 emptyCapsules / normalizeCapsules）。
 *
 * `pull` 对外形状（与 V3.1 gacha 对齐，但结果字段叫 `charmId`）：
 *   { count, spent, gained, stampsAfter, featuredId,
 *     results: [{ charmId, rarity, isNew, dupStamps, featured }],
 *     srPity, ssrPity, guaranteed }      // 后三个是抽完之后的值
 */
import { GACHA_RULES } from './second-life-gacha.js';

/* ── 常量 ─────────────────────────────────────────────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_STAMPS = GACHA_RULES.maxStamps;
/** 卡面主视觉前缀：64 张原创 charm-<id>.png（旧 40 在 assets/travel/v5，V7 新 24 在 assets/travel/v7；/life/art 先找 v7）。 */
const CHARM_ART_BASE = '/sharkpig-games/life/art/charm-';
/** charm 短句上限（按「字」算；V7 旅装系列最长 25 字，不截断）。 */
const QUIP_MAX = 32;

/* ── 64 只小生灵 / 小物 / 贴纸（顺序固定 = catalog 顺序 = SSR → SR → R；同稀有度内旧 40 在前、V7 旅装新 24 在后）──────── */

/** 16 只 SSR 小生灵（本期 UP 在这 16 只里轮换；旧 8 + V7 旅装 8）。 */
export const SSR_CHARM_IDS = Object.freeze([
  'cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time',
  'suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer',
]);

/** 24 只 SR 小物（旧 16 + V7 旅装 8）。 */
export const SR_CHARM_IDS = Object.freeze([
  'snore_pot', 'salt', 'postmark', 'snowball', 'music_box', 'cactus', 'candle', 'magnifier',
  'compass', 'pudding', 'wind_chime', 'knit_spider', 'shell_radio', 'star_jar', 'ink', 'travel_pillow',
  'bento_box', 'picnic_cloth', 'ticket_punch', 'umbrella', 'thermos', 'map_fold', 'snow_globe', 'walking_stick',
]);

/** 24 张 R 小贴纸（旧 16 + V7 旅装 8）。 */
export const R_CHARM_IDS = Object.freeze([
  'stamp', 'paper_boat', 'keyring', 'badge', 'shell', 'button', 'feather', 'pebble',
  'candy_wrap', 'dried_flower', 'ticket', 'map_scrap', 'bell', 'cap', 'clothespin', 'sticker',
  'luggage_tag', 'striped_sock', 'sleep_mask', 'film_roll', 'train_whistle', 'enamel_mug', 'bus_token', 'bandaid',
]);

/**
 * 64 只小生灵的原始设定（id / 名称 / 稀有度 / 怪癖短句）。
 * 旧 40：TRAVEL-V5-SPEC §6.1；V7 旅装新 24：design/travel-v5/v7-charms-manifest.mjs（名字/quip 原样）。
 * 短句只微调为可独立成句的短卡面，不写长文案、不新增设定。
 */
const CHARM_DEFS = [
  // ── SSR 8（小生灵）──
  { id: 'cloud', name: '糖霜云', rarity: 'SSR', quip: '窗边下一场很小的雨' },
  { id: 'moon_cat', name: '月光猫', rarity: 'SSR', quip: '趴在窗台打盹' },
  { id: 'crane', name: '纸鹤邮差', rarity: 'SSR', quip: '叼着信飞' },
  { id: 'sun_lamp', name: '小太阳灯', rarity: 'SSR', quip: '夜里把屋子烘暖' },
  { id: 'dew', name: '露水精灵', rarity: 'SSR', quip: '草叶上的小绿芽' },
  { id: 'star_snail', name: '星屑蜗牛', rarity: 'SSR', quip: '壳上有一小片银河' },
  { id: 'chime_ray', name: '风铃鳐', rarity: 'SSR', quip: '游过时留下一串风铃' },
  { id: 'tea_time', name: '时间茶壶', rarity: 'SSR', quip: '壶嘴冒着慢吞吞的钟表蒸汽' },
  // ── V7 SSR 8（旅装新系列；与旧 8 同稀有度，旧在前）──
  { id: 'suitcase_sprite', name: '行李箱精灵', rarity: 'SSR', quip: '总想再塞进一件小东西，箱子合上时还会满足地打个嗝。' },
  { id: 'atlas_moth', name: '地图蛾', rarity: 'SSR', quip: '夜里沿着虚线飞，翅膀上的山和海会泛起微光。' },
  { id: 'ticket_grub', name: '车票虫', rarity: 'SSR', quip: '每爬过一站，身体就悄悄长出一截新票根。' },
  { id: 'postmark_bird', name: '邮戳鸟', rarity: 'SSR', quip: '落在谁的信上，就给谁盖一枚看不见的邮戳。' },
  { id: 'harbor_lighthouse', name: '守港小灯塔', rarity: 'SSR', quip: '总在等一艘晚归的小船，灯一亮就精神百倍。' },
  { id: 'cloud_cable', name: '云上缆车', rarity: 'SSR', quip: '上坡时慢吞吞，下坡时忍不住哼起歌。' },
  { id: 'raincoat_sprite', name: '雨衣精灵', rarity: 'SSR', quip: '只在下雨天出门，喜欢把雨声折起来收进口袋。' },
  { id: 'stargazer', name: '观星小镜', rarity: 'SSR', quip: '白天打盹，夜里踮着脚找最亮的那颗星。' },
  // ── SR 16（旧小物）──
  { id: 'snore_pot', name: '打鼾茶壶', rarity: 'SR', quip: '一犯困就咕噜咕噜' },
  { id: 'salt', name: '海盐瓶', rarity: 'SR', quip: '摇一摇会撒出一点海风' },
  { id: 'postmark', name: '邮戳印章', rarity: 'SR', quip: '每盖一下都像在点头' },
  { id: 'snowball', name: '雪球', rarity: 'SR', quip: '捧久了会凉到手心' },
  { id: 'music_box', name: '音乐盒', rarity: 'SR', quip: '上紧发条就哼一小段' },
  { id: 'cactus', name: '小盆栽', rarity: 'SR', quip: '刺很软，只是不爱说话' },
  { id: 'candle', name: '烛台', rarity: 'SR', quip: '火苗总往有风的那边歪' },
  { id: 'magnifier', name: '放大镜', rarity: 'SR', quip: '总爱把小事看得很大' },
  { id: 'compass', name: '小罗盘', rarity: 'SR', quip: '不指北，只朝有点心的地方' },
  { id: 'pudding', name: '布丁', rarity: 'SR', quip: '轻轻一碰就晃三晃' },
  { id: 'wind_chime', name: '风铃', rarity: 'SR', quip: '没风的时候也会轻响' },
  { id: 'knit_spider', name: '织毛线的小蜘蛛', rarity: 'SR', quip: '织的围巾总少一个角' },
  { id: 'shell_radio', name: '贝壳收音机', rarity: 'SR', quip: '只调得到海浪那一台' },
  { id: 'star_jar', name: '星星罐', rarity: 'SR', quip: '夜里悄悄数自己的星星' },
  { id: 'ink', name: '墨水瓶', rarity: 'SR', quip: '瓶底藏着一句没写完的话' },
  { id: 'travel_pillow', name: '旅行枕', rarity: 'SR', quip: '沾过哪座城的味道就记得' },
  // ── V7 SR 8（旅装新系列；与旧 16 同稀有度，旧在前）──
  { id: 'bento_box', name: '旅行便当盒', rarity: 'SR', quip: '盖子一掀开，香味先替它打招呼。' },
  { id: 'picnic_cloth', name: '野餐布', rarity: 'SR', quip: '只要铺开来，哪儿都能变成草地。' },
  { id: 'ticket_punch', name: '检票小夹', rarity: 'SR', quip: '见到票根就轻轻咬一口，留下一颗小星星。' },
  { id: 'umbrella', name: '晴雨小伞', rarity: 'SR', quip: '撑开时总往旁边偏一点，把晴天让给同行的人。' },
  { id: 'thermos', name: '保温小壶', rarity: 'SR', quip: '抱在怀里能暖很久，倒出来的总是刚刚好。' },
  { id: 'map_fold', name: '地图折页', rarity: 'SR', quip: '折起来是口袋，摊开来是一整片远方。' },
  { id: 'snow_globe', name: '旅行水晶球', rarity: 'SR', quip: '摇一摇，就能把一座城重新下起雪来。' },
  { id: 'walking_stick', name: '手杖先生', rarity: 'SR', quip: '走三步就要歇一歇，却总说自己在探路。' },
  // ── R 16（旧小贴纸）──
  { id: 'stamp', name: '小邮票', rarity: 'R', quip: '角上总舍不得贴平' },
  { id: 'paper_boat', name: '纸船', rarity: 'R', quip: '只在杯垫那么大的水里航' },
  { id: 'keyring', name: '钥匙圈', rarity: 'R', quip: '一晃就叮叮响' },
  { id: 'badge', name: '小徽章', rarity: 'R', quip: '别在袖口偷偷反光' },
  { id: 'shell', name: '贝壳', rarity: 'R', quip: '贴近了能听见一点潮声' },
  { id: 'button', name: '纽扣', rarity: 'R', quip: '掉了也舍不得换' },
  { id: 'feather', name: '羽毛', rarity: 'R', quip: '轻得像一句没说完的话' },
  { id: 'pebble', name: '小石子', rarity: 'R', quip: '被水磨得圆滚滚' },
  { id: 'candy_wrap', name: '糖纸', rarity: 'R', quip: '揉一揉就沙沙响' },
  { id: 'dried_flower', name: '干花', rarity: 'R', quip: '还留着那天的颜色' },
  { id: 'ticket', name: '车票', rarity: 'R', quip: '边角被摸得有点卷' },
  { id: 'map_scrap', name: '地图碎片', rarity: 'R', quip: '缺的那一块最让人惦记' },
  { id: 'bell', name: '小铃铛', rarity: 'R', quip: '摇一摇像在应声' },
  { id: 'cap', name: '瓶盖', rarity: 'R', quip: '翻过来像枚小盾牌' },
  { id: 'clothespin', name: '小木夹', rarity: 'R', quip: '总想夹住一点什么' },
  { id: 'sticker', name: '贴纸', rarity: 'R', quip: '粘上了就舍不得撕' },
  // ── V7 R 8（旅装新系列；与旧 16 同稀有度，旧在前）──
  { id: 'luggage_tag', name: '行李牌', rarity: 'R', quip: '背面写着只有风能看懂的名字。' },
  { id: 'striped_sock', name: '条纹旅行袜', rarity: 'R', quip: '总少一只，另一只正在洗衣机里旅行。' },
  { id: 'sleep_mask', name: '云朵眼罩', rarity: 'R', quip: '一戴上，白天也能梦见夜里的星星。' },
  { id: 'film_roll', name: '小胶卷', rarity: 'R', quip: '每按一下快门，就偷偷收走一寸光。' },
  { id: 'train_whistle', name: '小火车哨', rarity: 'R', quip: '轻轻一吹，整条街都以为火车进站了。' },
  { id: 'enamel_mug', name: '搪瓷小杯', rarity: 'R', quip: '杯沿磕掉的一小点瓷，是上次露营的纪念。' },
  { id: 'bus_token', name: '乘车小币', rarity: 'R', quip: '被摸得发亮，却怎么也舍不得花掉。' },
  { id: 'bandaid', name: '小创可贴', rarity: 'R', quip: '走累了贴上它，连路都变得温柔。' },
];

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function own(obj, key) {
  return isObj(obj) && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function clampInt(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback === undefined ? min : fallback;
  return Math.max(min, Math.min(max, n));
}

/** 单行短文本：折叠空白、去首尾、按「字」截断。 */
function text(v, max) {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!s) return '';
  const chars = Array.from(s);
  return chars.length > max ? chars.slice(0, max).join('') : s;
}

function buildCharms() {
  return CHARM_DEFS.map((d) => Object.freeze({
    id: d.id,
    name: d.name,
    rarity: d.rarity,
    quip: text(d.quip, QUIP_MAX),
    image: CHARM_ART_BASE + d.id + '.png',
  }));
}

/** 64 张 charm 卡面（固定顺序：SSR 16 → SR 24 → R 24；同稀有度旧 40 在前、V7 新 24 在后；冻结只读）。 */
export const SL_CHARMS = Object.freeze(buildCharms());
/** 兼容别名（与旧 SL_CARDS 命名对齐；同一个冻结数组）。 */
export const CHARM_CATALOG = SL_CHARMS;

/** charmId → 卡面（只认自有键，`__proto__` 等挡掉）。 */
export const CHARM_BY_ID = Object.freeze(Object.fromEntries(SL_CHARMS.map((c) => [c.id, c])));

/** 按稀有度分组的固定 charm ID（抽卡选卡用；顺序固定，便于重放）。 */
const CHARM_IDS_BY_RARITY = Object.freeze({
  SSR: Object.freeze(SL_CHARMS.filter((c) => c.rarity === 'SSR').map((c) => c.id)),
  SR: Object.freeze(SL_CHARMS.filter((c) => c.rarity === 'SR').map((c) => c.id)),
  R: Object.freeze(SL_CHARMS.filter((c) => c.rarity === 'R').map((c) => c.id)),
});

/**
 * 公开规则（view `capsules.rules` 的唯一定义处；也与抽卡逻辑共用同一组数字）。
 * V6：概率/保底/50-50/启程/十连 SR+ 保持不变；取消重复返邮票与每趟 +10 邮票：
 *   - dupStamps = { R:0, SR:0, SSR:0 }（重复只升羁绊/copies，不返票）
 *   - tripStamps = 0（归来不再发；邮票唯一来源改为明信片首次收录 R+1/SR+2/SSR+3）
 *   - cloverStamps = 0（三叶草改钱包 cloverWallet，不再采草 +邮票）
 *   - welcomeStamps = 10（新档/迁移开张 10 张不变）
 */
export const CAPSULE_RULES = Object.freeze({
  rates: GACHA_RULES.rates,
  costs: GACHA_RULES.costs,
  srPity: GACHA_RULES.srPity,
  ssrPity: GACHA_RULES.ssrPity,
  beginnerSSR: GACHA_RULES.beginnerSSR,
  dupStamps: Object.freeze({ R: 0, SR: 0, SSR: 0 }),
  tripStamps: 0,
  welcomeStamps: GACHA_RULES.welcomeStamps,
  /** V6：三叶草改钱包货币（cloverWallet），不再给邮票；cloverMax 仍是庭院待采 0..3。 */
  cloverStamps: 0,
  cloverMax: 3,
  /** 上限（不投影进 rules；视图只需上面这些）。 */
  maxStamps: MAX_STAMPS,
  /** 本期 UP 小生灵的轮换周期：每 7 天一个桶（与旧 gacha 同 epoch 切桶）。 */
  featuredPeriodMs: GACHA_RULES.featuredPeriodMs,
  featuredPeriodDays: 7,
});

/* ── Travel V6：3 阶羁绊（由 capsules.owned[id] 份数派生，不改存储形状）────────── */
/**
 * 羁绊阶名：1 份=初见(1)；2–3 份=熟悉(2)；≥4 份=旅伴(3)。
 * 未拥有 = 0（未相识，不写入 bonds；UI 用 bonds[id] ?? 0）。
 */
export const BOND_NAMES = Object.freeze({ 1: '初见', 2: '熟悉', 3: '旅伴' });

/** 份数 → 羁绊阶：0 → 0；1 → 1；2–3 → 2；≥4 → 3。坏值按 0。 */
export function bondLevelOf(copies) {
  const n = Math.floor(Number(copies));
  if (!Number.isFinite(n) || n < 1) return 0;
  if (n >= 4) return 3;
  if (n >= 2) return 2;
  return 1;
}

/** 由 owned（id→份数）派生 bonds：仅已拥有 id→1|2|3（不含未拥有）。 */
export function bondsOf(owned) {
  const out = {};
  if (!isObj(owned)) return out;
  for (const [id, count] of Object.entries(owned)) {
    if (!own(CHARM_BY_ID, id)) continue;
    const level = bondLevelOf(count);
    if (level > 0) out[id] = level;
  }
  return out;
}

/* ── 确定性哈希（与 core/second-life-gacha.js 同款 FNV-1a + fmix32）────────── */

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mix32(h) {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** 0..1 的确定性随机；同一个字符串永远同一个值。 */
function hashUnit(seed) {
  return mix32(hash32(String(seed))) / 0x100000000;
}

/** 抽卡阈值（从规则派生）。 */
const RATE_SSR = CAPSULE_RULES.rates.SSR / 100;
const RATE_SR_PLUS = (CAPSULE_RULES.rates.SSR + CAPSULE_RULES.rates.SR) / 100;
const FEATURED_CHANCE = 0.5;

/** 从固定池里按 seed 确定性地挑一个（哈希最小的胜出，平票按 id）。 */
function pickCharm(pool, seed) {
  let best = null;
  for (const id of pool) {
    const score = hashUnit(String(seed) + ':' + id);
    if (!best || score < best.score || (score === best.score && id < best.id)) best = { id, score };
  }
  return best ? best.id : '';
}

/** seed 归一：只接受标量；空值/对象走固定 key（第 k 抽仍由 pulls 区分 → 确定性、十连与单抽等价）。 */
function seedKeyOf(seed) {
  if (typeof seed === 'string' && seed) return seed;
  if (typeof seed === 'number' && Number.isFinite(seed)) return String(seed);
  if (typeof seed === 'bigint' || typeof seed === 'boolean') return String(seed);
  return 'capsule-default';
}

/* ── 本期 UP 小生灵（每 7 天桶轮换 16 只 SSR；投影与抽卡共用同一个函数）──────── */

/**
 * 当前本期 UP 的 charm id：按 epoch 毫秒每 7 天切一个桶，16 只 SSR 循环（旧 8 之后接 V7 新 8）。
 * 坏 now（NaN/负数）当 0 处理（第 0 桶 = cloud）。
 */
export function featuredCharmId(now) {
  const n = Number(now);
  const ms = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  const bucket = Math.floor(ms / CAPSULE_RULES.featuredPeriodMs);
  const len = SSR_CHARM_IDS.length;
  return SSR_CHARM_IDS[((bucket % len) + len) % len];
}

/** 当前本期 UP 的卡面（只读）；轮换表异常时退回第一张 SSR。 */
export function featuredCharm(now) {
  return CHARM_BY_ID[featuredCharmId(now)] || SL_CHARMS[0];
}

/* ── 状态：默认 / 清洗 ───────────────────────────────────────────────────── */

/**
 * 全新的扭蛋状态：pulls 0 / 保底 0 / 空卡册；`welcome:true` 表示开张 10 张已结清
 * （迁移的 +10 在 second-life.js 的 normalizeSecondLife 里按「旧 gacha 存在且 capsules 缺失」只发一次）。
 */
export function emptyCapsules() {
  return { pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, owned: {}, welcome: true };
}

/**
 * 清洗 capsules 状态（坏档不抛错）：
 *   - 非普通对象（undefined/null/数组/字符串/数字…）→ 全新空状态（不在这里发邮票；
 *     发不发 +10 由 second-life.js 依据「旧 gacha 是否存在」决定）；
 *   - 普通对象 → 只清洗，不再发 welcome：
 *       · pulls 0..1e9；srPity 0..9；ssrPity 0..59；guaranteed 只认 true；
 *       · owned 只留 64 个合法 charm id（自有键，挡 __proto__），次数 1..9999；
 *       · welcome 归一为 true（开张 10 张已结清；仅状态字段，不投影）。
 *   - 结果永远全新对象（无共享引用）。
 */
export function normalizeCapsules(raw) {
  if (!isObj(raw)) return emptyCapsules();

  const owned = {};
  const rawOwned = isObj(raw.owned) ? raw.owned : {};
  for (const [charmId, val] of Object.entries(rawOwned)) {
    if (!own(CHARM_BY_ID, charmId)) continue;
    const n = Math.floor(Number(val));
    if (!Number.isFinite(n) || n < 1) continue;
    owned[charmId] = Math.min(9999, n);
  }

  return {
    pulls: clampInt(raw.pulls, 0, 1e9, 0),
    srPity: clampInt(raw.srPity, 0, CAPSULE_RULES.srPity - 1, 0),
    ssrPity: clampInt(raw.ssrPity, 0, CAPSULE_RULES.ssrPity - 1, 0),
    guaranteed: raw.guaranteed === true,
    owned,
    welcome: true,
  };
}

/**
 * 清洗三叶草数量：0..3 整数；缺失/非数字/坏值默认 3（初始与迁移都是 3 株）；
 * 负数夹到 0、超上限夹到 3；数字字符串按数值处理。
 */
export function normalizeClovers(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return CAPSULE_RULES.cloverMax;
    return Math.max(0, Math.min(CAPSULE_RULES.cloverMax, Math.floor(raw)));
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.max(0, Math.min(CAPSULE_RULES.cloverMax, Math.floor(n)));
  }
  return CAPSULE_RULES.cloverMax;
}

/** 给三叶草数量做一次夹紧（供归来回填等内部用）。 */
export function clampClovers(v) {
  return normalizeClovers(v);
}

/* ── 抽卡：纯算法（十连 = 连续 10 次单抽）────────────────────────────────── */

/**
 * 扭蛋纯函数：不改入参，返回新 capsules、新邮票数与对外 pull 摘要。
 * 邮票从 `stamps` 传入（= state.secondLife.gacha.stamps），返回的 `stamps` 是抽后余量。
 * @param {{capsules?:object, stamps?:number, count?:number, now?:number, seed?:any}} [input]
 * @returns {{ok:true, capsules:object, stamps:number, pull:object}|{ok:false, reason:'bad-count'|'no-stamps'}}
 */
export function drawCapsules({ capsules, stamps, count, now, seed } = {}) {
  const c0 = normalizeCapsules(capsules);
  // 只收数字 1 或 10（'10' / true / 1.5 / 2 一律 bad-count；路由 body 来自 JSON，正常是 number）。
  const n = count;
  if (n !== 1 && n !== 10) return { ok: false, reason: 'bad-count' };
  const cost = n === 1 ? CAPSULE_RULES.costs.single : CAPSULE_RULES.costs.ten;
  const startStamps = clampInt(stamps, 0, MAX_STAMPS, 0);
  if (startStamps < cost) return { ok: false, reason: 'no-stamps' };

  const seedKey = seedKeyOf(seed);
  const featuredId = featuredCharmId(now);

  const owned = { ...c0.owned };
  let wallet = startStamps - cost;
  let pulls = c0.pulls;
  let srPity = c0.srPity;
  let ssrPity = c0.ssrPity;
  let guaranteed = c0.guaranteed;
  let gained = 0;
  const results = [];

  for (let i = 0; i < n; i++) {
    // 全局第 (pulls + 1) 抽：盐里只放全局索引，所以十连与「同 seed 连做 10 次单抽」逐张一致。
    const k = pulls;
    const salt = 'pull:' + k + ':';

    // 1) 稀有度：基础概率 + 硬保底（与旧 gacha 同一套数字/顺序）
    const beginnerForceSSR = pulls === CAPSULE_RULES.beginnerSSR - 1 && ssrPity >= CAPSULE_RULES.beginnerSSR - 1;
    const forceSSR = beginnerForceSSR || ssrPity >= CAPSULE_RULES.ssrPity - 1;
    const forceSRPlus = srPity >= CAPSULE_RULES.srPity - 1;
    const r = hashUnit(seedKey + ':' + salt + 'r');
    let rarity;
    if (forceSSR) {
      rarity = 'SSR';
    } else if (forceSRPlus) {
      // SR+ 保底只把 R 升级成 SR；SSR 仍按基础 3% 判
      rarity = r < RATE_SSR ? 'SSR' : 'SR';
    } else {
      rarity = r < RATE_SSR ? 'SSR' : r < RATE_SR_PLUS ? 'SR' : 'R';
    }

    // 2) 选小生灵
    let charmId = '';
    let featured = false;
    if (rarity === 'SSR') {
      // 大保底：guaranteed=true 直接当期；否则 50% 当期 / 50% 其余 15 只（全池始终在池）
      const coin = hashUnit(seedKey + ':' + salt + 'featured');
      const takeFeatured = guaranteed || coin < FEATURED_CHANCE;
      if (takeFeatured) {
        charmId = featuredId;
        featured = true;
      } else {
        const others = CHARM_IDS_BY_RARITY.SSR.filter((id) => id !== featuredId);
        charmId = pickCharm(others, seedKey + ':' + salt + 'charm');
      }
      guaranteed = !featured; // 当期 → 清大保底；歪了 → 下次 SSR 必当期
    } else {
      charmId = pickCharm(rarity === 'SR' ? CHARM_IDS_BY_RARITY.SR : CHARM_IDS_BY_RARITY.R, seedKey + ':' + salt + 'charm');
    }

    // 3) 计数：抽到对应稀有度清零；否则连续未出 +1
    if (rarity === 'SSR') {
      ssrPity = 0;
      srPity = 0;
    } else if (rarity === 'SR') {
      ssrPity = Math.min(CAPSULE_RULES.ssrPity - 1, ssrPity + 1);
      srPity = 0;
    } else {
      ssrPity = Math.min(CAPSULE_RULES.ssrPity - 1, ssrPity + 1);
      srPity = Math.min(CAPSULE_RULES.srPity - 1, srPity + 1);
    }

    // 4) 入库（V6：重复不返邮票；份数+1 → 羁绊阶提升；dupStamps 恒 0、gained 恒 0）
    const had = own(owned, charmId) ? owned[charmId] : 0;
    const isNew = had === 0;
    owned[charmId] = Math.min(9999, had + 1);
    const copies = owned[charmId];
    const bond = bondLevelOf(copies);
    pulls += 1;
    results.push({ charmId, rarity, isNew, dupStamps: 0, featured, copies, bond });
  }

  const capsulesOut = { pulls, srPity, ssrPity, guaranteed, owned, welcome: true };
  const pull = {
    count: n,
    spent: cost,
    gained,
    stampsAfter: wallet,
    featuredId,
    results,
    // 以下三个是「抽完之后」的计数，供 UI 直接展示进度
    srPity,
    ssrPity,
    guaranteed,
  };
  return { ok: true, capsules: capsulesOut, stamps: wallet, pull };
}
