/**
 * core/second-life-content.js —— 「它不在家的时候」内容库（TRAVEL-V3-SPEC §6）
 *
 * 只放数据与纯选择函数：不联网、不读文件、不读时钟、不用随机数；
 * 同一组入参（cityId / stage / seed / takenKeepsakeId）永远得到同一份结果，
 * 变化只来自入参 seed 的哈希。
 *
 * 分工：
 *   - 城市事实、标签、小吃、NPC 一律取自 core/cities.js（这里不新增真实世界事实）；
 *   - 12 个深度城有 3 个 stage 的专属故事（SL_CITY_MOMENTS）；88 个标准城按标签/事实/前提派生；
 *   - 这里只写鲨猪自己的动作与短句：有点馋、嘴硬、头套歪了懒得扶。
 *
 * 固定 id：
 *   - 物件 16 个：ticket, key, pressed_leaf, shell, button, ribbon, postcard,
 *     bus_ticket, receipt, paper_bag, chipped_cup, toy_cat, feather, coin, map_scrap, lunchbox
 *   - 朋友 16 个：12 个本地朋友（grandma … ferry_captain）+ 4 个客人（station_cat, pigeon, little_dog, old_traveler）
 *   - 素材文件名固定：friend-<id>.jpg / object-<id>.jpg（裸文件名，由 view/路由拼 /life/art/ 前缀）；
 *     图片是否已生成不影响本文件，也绝不在运行时检查文件。
 *
 * 文案口径（与 COPY.md 一致）：
 *   - 省略号用「…」，引号用「」，不用感叹号与英文引号；数字只保留城市事实里的「28 路」；
 *   - 不写归期、倒计时、剩余时间；不写失败/属性/奖励/领取；不写「你/用户」；不写鸡汤与 AI 自指。
 */

import { cityById } from './cities.js';

/* ══════════════════════════════════════════════════════════════════════════
 * 一、固定表（§6 必须导出）
 * ══════════════════════════════════════════════════════════════════════════ */

/**
 * 16 件会被它带回来的小东西。
 * image 是裸文件名（assets/travel/v3/object-<id>.jpg）；extra 的 emoji 供无图回退。
 */
export const SL_OBJECTS = Object.freeze({
  ticket: {
    id: 'ticket',
    name: '票根',
    image: 'object-ticket.jpg',
    kind: 'paper',
    emoji: '🎫',
    note: '票根被攥得起了毛边。它说不是紧张，是手没地方放。',
  },
  key: {
    id: 'key',
    name: '旧钥匙',
    image: 'object-key.jpg',
    kind: 'trinket',
    emoji: '🔑',
    note: '一把不知道开哪扇门的旧钥匙。它说先收着，说不定哪天用得上。',
  },
  pressed_leaf: {
    id: 'pressed_leaf',
    name: '压平的叶子',
    image: 'object-pressed_leaf.jpg',
    kind: 'nature',
    emoji: '🍂',
    note: '叶子压在本子里，叶脉还很清楚。它说本来想带新鲜的，怕蔫。',
  },
  shell: {
    id: 'shell',
    name: '小贝壳',
    image: 'object-shell.jpg',
    kind: 'nature',
    emoji: '🐚',
    note: '贝壳贴着耳朵能听见海。它说听过了，里面是空的，但没舍得扔。',
  },
  button: {
    id: 'button',
    name: '纽扣',
    image: 'object-button.jpg',
    kind: 'trinket',
    emoji: '🔘',
    note: '一枚掉了的纽扣，背面还留着线头。它说不是它掉的，先替人收着。',
  },
  ribbon: {
    id: 'ribbon',
    name: '布带子',
    image: 'object-ribbon.jpg',
    kind: 'trinket',
    emoji: '🎀',
    note: '一截布带子，打着个不太好看的结。它说系在包上，好认。',
  },
  postcard: {
    id: 'postcard',
    name: '明信片',
    image: 'object-postcard.jpg',
    kind: 'paper',
    emoji: '💌',
    note: '一张没写字的明信片。它说留着，等想好写什么再写。',
  },
  bus_ticket: {
    id: 'bus_ticket',
    name: '公交车票',
    image: 'object-bus_ticket.jpg',
    kind: 'paper',
    emoji: '🚌',
    note: '一张被揉过的公交车票，边角有折痕。它说留着当书签，比纸片结实。',
  },
  receipt: {
    id: 'receipt',
    name: '小票',
    image: 'object-receipt.jpg',
    kind: 'paper',
    emoji: '🧾',
    note: '一张小票，字被磨得有点淡。它说留着对账，其实一回也没对过。',
  },
  paper_bag: {
    id: 'paper_bag',
    name: '纸袋',
    image: 'object-paper_bag.jpg',
    kind: 'paper',
    emoji: '🛍️',
    note: '纸袋底沾着一点油。它说袋子没舍得扔，留着装下一次的零碎。',
  },
  chipped_cup: {
    id: 'chipped_cup',
    name: '缺口杯',
    image: 'object-chipped_cup.jpg',
    kind: 'kitchen',
    emoji: '☕',
    note: '杯沿缺了个小口。它说装水会漏一点，装热的刚好。',
  },
  toy_cat: {
    id: 'toy_cat',
    name: '小猫摆件',
    image: 'object-toy_cat.jpg',
    kind: 'toy',
    emoji: '🐱',
    note: '一只巴掌大的小猫摆件，尾巴补过。它说不是它买的，是人家看它喜欢，塞给它的。',
  },
  feather: {
    id: 'feather',
    name: '羽毛',
    image: 'object-feather.jpg',
    kind: 'nature',
    emoji: '🪶',
    note: '一根灰白的羽毛，不知道是什么鸟的。它说捡的时候没看见鸟，只看见它落下来。',
  },
  coin: {
    id: 'coin',
    name: '硬币',
    image: 'object-coin.jpg',
    kind: 'trinket',
    emoji: '🪙',
    note: '一枚磨得看不清字的硬币。它说值不了多少，滚到脚边就收着。',
  },
  map_scrap: {
    id: 'map_scrap',
    name: '地图碎片',
    image: 'object-map_scrap.jpg',
    kind: 'paper',
    emoji: '🗺️',
    note: '撕下来的一角地图，边上画了条歪线。它说路是照着这条线走的，走没走对另说。',
  },
  lunchbox: {
    id: 'lunchbox',
    name: '铁皮饭盒',
    image: 'object-lunchbox.jpg',
    kind: 'kitchen',
    emoji: '🍱',
    note: '铁皮饭盒，盖子有点合不严。它说里面的东西吃完了，盒子得还。',
  },
});

/**
 * 16 位朋友：12 个深度城的本地朋友（guest:false，带 cityId）+ 4 个到处都可能碰到的客人（guest:true）。
 * 客人的 `line` 是它/他/她/它们自己说的一句短话（Return.guest.line 的来源）。
 * image 是裸文件名（assets/travel/v3/friend-<id>.jpg）。
 */
export const SL_FRIENDS = Object.freeze({
  grandma: {
    id: 'grandma',
    name: '外婆',
    role: '住在成都的外婆',
    image: 'friend-grandma.jpg',
    cityId: 'chengdu',
    guest: false,
  },
  tea_owner: {
    id: 'tea_owner',
    name: '茶屋老板',
    role: '京都茶屋的老板',
    image: 'friend-tea_owner.jpg',
    cityId: 'kyoto',
    guest: false,
  },
  tram_cat: {
    id: 'tram_cat',
    name: '电车猫',
    role: '里斯本电车站的猫',
    image: 'friend-tram_cat.jpg',
    cityId: 'lisbon',
    guest: false,
  },
  ferry_clerk: {
    id: 'ferry_clerk',
    name: '渡轮售票员',
    role: '伊斯坦布尔渡轮的售票员',
    image: 'friend-ferry_clerk.jpg',
    cityId: 'istanbul',
    guest: false,
  },
  dock_fisher: {
    id: 'dock_fisher',
    name: '码头渔夫',
    role: '开普敦码头的渔夫',
    image: 'friend-dock_fisher.jpg',
    cityId: 'capetown',
    guest: false,
  },
  spice_seller: {
    id: 'spice_seller',
    name: '香料摊主',
    role: '马拉喀什的香料摊主',
    image: 'friend-spice_seller.jpg',
    cityId: 'marrakech',
    guest: false,
  },
  market_auntie: {
    id: 'market_auntie',
    name: '市场阿姨',
    role: '墨西哥城的市场阿姨',
    image: 'friend-market_auntie.jpg',
    cityId: 'mexicocity',
    guest: false,
  },
  bookstore_owner: {
    id: 'bookstore_owner',
    name: '书店老板',
    role: '纽约书店的老板',
    image: 'friend-bookstore_owner.jpg',
    cityId: 'newyork',
    guest: false,
  },
  lima_fisher: {
    id: 'lima_fisher',
    name: '渔夫',
    role: '利马海边的渔夫',
    image: 'friend-lima_fisher.jpg',
    cityId: 'lima',
    guest: false,
  },
  beach_vendor: {
    id: 'beach_vendor',
    name: '海滩小贩',
    role: '里约海滩的小贩',
    image: 'friend-beach_vendor.jpg',
    cityId: 'rio',
    guest: false,
  },
  barista: {
    id: 'barista',
    name: '咖啡师',
    role: '墨尔本巷子里的咖啡师',
    image: 'friend-barista.jpg',
    cityId: 'melbourne',
    guest: false,
  },
  ferry_captain: {
    id: 'ferry_captain',
    name: '渡轮船长',
    role: '悉尼渡轮的船长',
    image: 'friend-ferry_captain.jpg',
    cityId: 'sydney',
    guest: false,
  },
  station_cat: {
    id: 'station_cat',
    name: '站台猫',
    role: '站台上的猫',
    image: 'friend-station_cat.jpg',
    guest: true,
    line: '「车来了，走不走？」',
  },
  pigeon: {
    id: 'pigeon',
    name: '鸽子',
    role: '不怕人的鸽子',
    image: 'friend-pigeon.jpg',
    guest: true,
    line: '「有吃的？分我一点。」',
  },
  little_dog: {
    id: 'little_dog',
    name: '小狗',
    role: '街边的小狗',
    image: 'friend-little_dog.jpg',
    guest: true,
    line: '「我就跟着，不抢。」',
  },
  old_traveler: {
    id: 'old_traveler',
    name: '老旅人',
    role: '走了很多地方的老旅人',
    image: 'friend-old_traveler.jpg',
    guest: true,
    line: '「坐一会儿吧，路又不跑。」',
  },
});

/**
 * 它回来后多出的小习惯（用行为与一句话表达，不做数值）。
 * 12 个深度城各有一个专属习惯（第一次去带回）；另外 10 个是通用习惯，
 * 深度城第 3 个 stage 与标准城会挑到。
 */
export const SL_HABITS = Object.freeze([
  { id: 'h_chengdu', text: '我现在吃不完会先说「留着」，不硬撑。' },
  { id: 'h_kyoto', text: '我现在进门之前，会先把伞上的水抖干净。' },
  { id: 'h_lisbon', text: '我现在坐电车会挑靠窗的位置，哪怕只坐两站。' },
  { id: 'h_istanbul', text: '我现在看见猫在忙，会等它先走，不伸手。' },
  { id: 'h_capetown', text: '我现在风大的时候，先按住头套，再看别的。' },
  { id: 'h_marrakech', text: '我现在闻到不认识的香味，会站着多闻两下再问。' },
  { id: 'h_mexicocity', text: '我现在买吃的之前，会先看看别人手里那份有多大。' },
  { id: 'h_newyork', text: '我现在会把看中的书先夹在胳膊底下，装作再逛逛。' },
  { id: 'h_lima', text: '我现在遇到雾，会先听声音再迈步。' },
  { id: 'h_rio', text: '我现在听到音乐，脚会先跟着点两下，再装作没事。' },
  { id: 'h_melbourne', text: '我现在喝完东西，会顺手把杯子送回柜台。' },
  { id: 'h_sydney', text: '我现在坐船会挑能看见桥的那一边站。' },
  { id: 'h_sniff_first', text: '我现在拆开吃的之前，会先凑近闻一下。' },
  { id: 'h_share_bite', text: '我现在吃到好吃的，会留一小口，不声张地推过去。' },
  { id: 'h_save_ticket', text: '我现在票根不随手扔，会先塞进包侧袋。' },
  { id: 'h_extra_ask', text: '我现在买吃的会多问一句「还有吗」，问完又说不用。' },
  { id: 'h_check_bag', text: '我现在出门前会摸一下包，确认带没带吃的。' },
  { id: 'h_paper_bag', text: '我现在纸袋舍不得扔，会叠平了夹在书里。' },
  { id: 'h_count_stairs', text: '我现在爬台阶会数数，数乱了就从头数。' },
  { id: 'h_hold_umbrella', text: '我现在天晴也会往包里塞一把伞。' },
  { id: 'h_slow_at_water', text: '我现在路过水边，会放慢脚步看一会儿。' },
  { id: 'h_return_thing', text: '我现在借了人家的东西，会记着还，哪怕只是一只杯子。' },
]);

/**
 * 食堂 12 种食材的口味（键 = core/economy.js 的 CATALOG key）。
 * 值域：sweet / savory / warm / spicy / cool / bitter；只用于口味描述，不参与数值。
 */
export const SL_TASTES = Object.freeze({
  'snack.corn': 'sweet',
  'snack.jianbing': 'savory',
  'snack.noodle': 'warm',
  'snack.chips': 'savory',
  'snack.rice': 'warm',
  'snack.chicken': 'spicy',
  'snack.hotpot': 'spicy',
  'drink.water': 'cool',
  'drink.tea': 'bitter',
  'drink.mangopomelo': 'sweet',
  'drink.chagee': 'sweet',
  'drink.luckin': 'bitter',
});

/** 首趟优先的深度城市（6 个 tier 1 深度城；engine 用 seed 从中挑）。 */
export const SL_STARTER_CITIES = Object.freeze([
  'chengdu',
  'kyoto',
  'lisbon',
  'mexicocity',
  'capetown',
  'melbourne',
]);

/* ══════════════════════════════════════════════════════════════════════════
 * 二、深度城故事（12 城 × 3 stage）
 *
 * 每格结构：
 *   {
 *     title, lines: [4 条，build 时按 seed 去掉 1 条，剩 3 条],
 *     note, caption, filter: 'none'|'warm'|'rain'|'dusk'|'faded',
 *     objectId, friendId, guestId: string|null, habitId: string|null,
 *     promise: { id, text }|null,
 *     mid: { texts: [2 条], caption },
 *   }
 *
 * 约定：
 *   - stage 1：第一次到这座城；本地朋友 + 城市小吃/标签/前提都在这一趟出现；带回该城的专属习惯。
 *   - stage 2：第二次来；把 stage 1 留下的「小麻烦」补上；带回一个约定（promise）与一位客人。
 *   - stage 3：第三次来；像回一个去过的地方；再带一个小习惯（通用池）与一位客人。
 *   - promise id 固定为 'promise-<cityId>'，同一座城只许一个。
 *   - 只用 cities.js 的事实/标签/前提/小吃/NPC；不新增地名、店名、人名。
 * ══════════════════════════════════════════════════════════════════════════ */

export const SL_CITY_MOMENTS = Object.freeze({
  /* ── 成都：茶馆 / 青城山 / 外婆；小吃蛋烘糕；前提「外婆托它带一道菜，但菜市场收摊了」 ── */
  chengdu: {
    1: {
      title: '成都 · 茶馆门口等人的下午',
      lines: [
        '外婆托我带的那道菜还没买到，菜市场就收摊了；我拎着空袋子，站在巷口想怎么交代。',
        '外婆没提菜的事，先塞了个蛋烘糕；我嘴上说不饿，接得比谁都快。',
        '茶馆里一坐就是一下午；我本来只想歇个脚，结果坐到天快黑。',
        '走的时候，外婆把铁皮饭盒塞进我包里；我说太沉，手却按着盒盖没松。',
      ],
      note: '头一趟到成都，菜没买到，先被外婆喂饱了。茶馆的下午很长，我嘴硬说无聊，其实没舍得走。',
      caption: '茶馆门口，饭盒抱在怀里',
      filter: 'warm',
      objectId: 'lunchbox',
      friendId: 'grandma',
      guestId: null,
      habitId: 'h_chengdu',
      promise: null,
      mid: {
        texts: [
          '在成都的茶馆里坐着，一坐就是一下午；我嘴上说无聊，杯子空了也没动。',
          '到了成都，先去了茶馆；一坐下就不想动，连菜市场收摊的事都差点忘了。',
        ],
        caption: '成都 · 茶馆的下午',
      },
    },
    2: {
      title: '成都 · 赶在收摊前',
      lines: [
        '这回学乖了，先奔菜市场；外婆要的那道菜，我赶在收摊前拎到了手里。',
        '外婆接过菜，嘴上说「买贵了」，转身就进了厨房；我在门口闻了半天。',
        '茶馆里跟老旅人拼桌，他讲了一路，我光顾着听，茶凉了才想起来喝。',
        '青城山没爬到顶，在半山腰捡了片叶子就折返了；不是走不动，是包里的蛋烘糕太香。',
      ],
      note: '又来成都。菜买到了，外婆嘴上嫌贵，锅里一点没剩。茶馆的茶凉了，我还是喝完了。',
      caption: '菜市场收摊前，袋子还提在手里',
      filter: 'warm',
      objectId: 'pressed_leaf',
      friendId: 'grandma',
      guestId: 'old_traveler',
      habitId: null,
      promise: { id: 'promise-chengdu', text: '下次来成都，要陪外婆去趟菜市场；她挑菜，我拎袋子，不喊沉。' },
      mid: {
        texts: [
          '在成都的菜市场里挤了一圈，手里拎着外婆要的菜；怕挤坏，抱在怀里。',
          '茶馆里拼桌的老旅人讲得正起劲，我听着听着，把杯子里的茶喝到了底。',
        ],
        caption: '成都 · 菜市场收摊前',
      },
    },
    3: {
      title: '成都 · 外婆的灶台边',
      lines: [
        '外婆的灶台边站了一会儿，她嫌我碍事，又往我手里塞了块蛋烘糕。',
        '茶馆里那只杯子边上有个小口；我多看了两眼，人家就让我带走了。',
        '青城山还是没爬到顶；这回不怪蛋烘糕，是半山腰有块平地，我坐着不想起。',
        '巷口的小狗跟了我一路；我掰了一小块蛋烘糕给它，它没吃，我替它吃了。',
      ],
      note: '成都来了几趟，路认得差不多了。外婆的灶台边最好闻；茶馆的下午，我还是坐得住。',
      caption: '外婆的灶台边，筷子先伸过去了',
      filter: 'warm',
      objectId: 'chipped_cup',
      friendId: 'grandma',
      guestId: 'little_dog',
      habitId: 'h_share_bite',
      promise: null,
      mid: {
        texts: [
          '在成都的巷口被一只小狗跟了一路；我走它也走，我停它也停。',
          '茶馆里坐定，杯子边上那个小口正对着我；我转了个方向，继续喝。',
        ],
        caption: '成都 · 巷口的小狗',
      },
    },
  },

  /* ── 京都：茶屋 / 鸭川 / 雨；小吃抹茶团子；前提「茶屋打烊了，伞还没还」 ── */
  kyoto: {
    1: {
      title: '京都 · 茶屋打烊以后',
      lines: [
        '到茶屋的时候已经打烊了，伞还拎在手里；我在门口站了一会儿，雨没停。',
        '鸭川边上有人站着等雨；我也跟着等了一会儿，等到头套湿了才想起伞在手里。',
        '茶屋老板正准备关门，看见我手里的伞，先笑了；转身端出一碟抹茶团子。',
        '柜台上有一张没写字的明信片；老板说拿了就得写点什么，我还没想好。',
      ],
      note: '头一趟到京都，茶屋的门关了一半，伞算是还上了。抹茶团子很甜，我嘴上说太甜，吃到最后一口才停。',
      caption: '茶屋门口，伞靠在墙边',
      filter: 'rain',
      objectId: 'postcard',
      friendId: 'tea_owner',
      guestId: null,
      habitId: 'h_kyoto',
      promise: null,
      mid: {
        texts: [
          '在鸭川边上站了一会儿，等雨的人比打伞的多；伞拎在手里没撑，头套替我挡着。',
          '茶屋的门关着，我在门口闻到一点甜味；说不清是不是抹茶团子，反正我没走。',
        ],
        caption: '京都 · 鸭川边，等雨',
      },
    },
    2: {
      title: '京都 · 鸭川的雨停了一下',
      lines: [
        '茶屋老板这回没急着关门，给我留了靠里的位置；我把明信片写好了，字歪歪扭扭。',
        '鸭川边上还是有人等雨；这回雨先停了，他们站了一会儿才散，我也多站了一会儿。',
        '老板递抹茶团子的时候多给了一串；我数了两遍，没问为什么，先吃了。',
        '鸭川边捡了片被雨打下来的叶子，压进本子里；叶脉很清楚。',
      ],
      note: '又来京都，茶屋的灯亮着，雨倒是先停了。明信片写好了，没敢再看第二遍；团子还是甜，我还是说太甜。',
      caption: '鸭川边，叶子夹在本子里',
      filter: 'faded',
      objectId: 'pressed_leaf',
      friendId: 'tea_owner',
      guestId: 'pigeon',
      habitId: null,
      promise: { id: 'promise-kyoto', text: '下次来京都，要在鸭川边好好等一场雨，再去茶屋吃一碟抹茶团子。' },
      mid: {
        texts: [
          '在鸭川边蹲着看鸽子；它不怕我，我怕它啄我手里的团子。',
          '茶屋的靠里位置真不错，能看见门口每一个进来的人；我坐了很久，没舍得走。',
        ],
        caption: '京都 · 茶屋靠里的位置',
      },
    },
    3: {
      title: '京都 · 雨没来',
      lines: [
        '这回天没下雨，我还是把伞带上了；茶屋老板看见，说这回可要记着还。',
        '鸭川边等雨的人换了一拨；有个老旅人站得最久，我陪他站了一会儿，谁也没说话。',
        '老板给了我一只缺口的茶碗，说这只本来就不卖；我推了两次，还是收下了。',
        '抹茶团子吃到最后，嘴里有点苦；我说明明是甜的，老板笑了一下，没拆穿。',
      ],
      note: '京都来了几趟，茶屋的门一响我就知道该往哪坐。雨没来，伞倒是一直带着；团子还是甜的，我懒得改口。',
      caption: '茶屋门口，缺口的茶碗捧在手里',
      filter: 'warm',
      objectId: 'chipped_cup',
      friendId: 'tea_owner',
      guestId: 'old_traveler',
      habitId: 'h_hold_umbrella',
      promise: null,
      mid: {
        texts: [
          '在鸭川边和一个老旅人并排站着，等一场没来的雨；他等他的，我等我的。',
          '茶屋的团子快吃完了，碗底留了一点抹茶粉；我拿手指抹了，没浪费。',
        ],
        caption: '京都 · 鸭川边，雨没来',
      },
    },
  },

  /* ── 里斯本：电车 / 瓷砖 / 蛋挞；小吃饭蛋挞；前提「末班电车要开了，猫还在站台」 ── */
  lisbon: {
    1: {
      title: '里斯本 · 末班电车',
      lines: [
        '末班电车要开了，站台上还有只猫没动；我蹲下去问它走不走，它只看了我一眼。',
        '车要开的时候，猫才慢悠悠跳上来；我跟着上去，28 路穿过老城，我抱着蛋挞怕压扁。',
        '瓷砖墙在车窗外一块块过去；我把票根攥在手里，怕弄丢，又怕攥皱。',
        '蛋挞还热着；我本来想留到下车，没忍住，先咬了一口。',
      ],
      note: '头一趟到里斯本，差一点没赶上末班电车，猫倒是稳稳上了车。蛋挞很烫，我嘴上说不急，舌头先急了。',
      caption: '电车站台，猫先上了车',
      filter: 'dusk',
      objectId: 'ticket',
      friendId: 'tram_cat',
      guestId: null,
      habitId: 'h_lisbon',
      promise: null,
      mid: {
        texts: [
          '在站台上等电车，一只猫蹲在我脚边；我们谁也没催谁，车来得比想的慢。',
          '28 路穿过老城的时候，我贴着窗看瓷砖；差点坐过站，被猫尾巴扫了一下才回神。',
        ],
        caption: '里斯本 · 站台上等电车',
      },
    },
    2: {
      title: '里斯本 · 瓷砖墙下',
      lines: [
        '这回不赶末班车了；我在瓷砖墙下慢慢走，28 路从身边过去了两趟，我没上。',
        '电车猫今天没在站台；我找了一圈，它蹲在瓷砖墙的阴影里打盹。旁边摊子上有只巴掌大的小猫摆件，尾巴补过，我多看了两眼，摊主就塞给我了。',
        '蛋挞买了一盒，我坐在台阶上先吃了一个；想起该留几个，手已经又伸进盒里了。',
        '一只鸽子落在墙头盯着我的蛋挞；我掰了一点给它，它啄了两下就飞了，我怀疑它嫌少。',
      ],
      note: '又来里斯本，不赶车了，反而把瓷砖一块块看清楚了。蛋挞买多了，我嘴上说留着慢慢吃，走到巷口就少了一半。',
      caption: '瓷砖墙下，一盒蛋挞放在台阶上',
      filter: 'warm',
      objectId: 'toy_cat',
      friendId: 'tram_cat',
      guestId: 'pigeon',
      habitId: null,
      promise: { id: 'promise-lisbon', text: '下次来里斯本，要坐一趟不赶时间的 28 路，再买一盒蛋挞慢慢吃。' },
      mid: {
        texts: [
          '在瓷砖墙下坐着，蛋挞盒放在膝盖上；一只鸽子在两步外来回走，比我还不客气。',
          '28 路过去的时候，我正蹲在巷口看猫；车走了才想起来，我本来是要上车的。',
        ],
        caption: '里斯本 · 瓷砖墙下',
      },
    },
    3: {
      title: '里斯本 · 28 路又来了',
      lines: [
        '28 路又来了，我没急着上；先看它慢慢穿过老城，像看一个熟人走过巷子。',
        '电车猫在站台等我；我一坐下，它就跳上旁边的位置，尾巴扫到我的手。',
        '老旅人在站台问路，我给他指了方向；其实我也是凭瓷砖的颜色认的。',
        '蛋挞纸袋被我叠好塞进包里；不是舍不得，是袋子上的油印看着香。',
      ],
      note: '里斯本来了几趟，28 路还是老样子，穿过老城的时候，我还是贴着窗看。猫认得我了，见我上车就挪了挪位置；蛋挞还是烫嘴，我还是没等它凉。',
      caption: '站台上，猫和我并排坐着',
      filter: 'dusk',
      objectId: 'paper_bag',
      friendId: 'tram_cat',
      guestId: 'old_traveler',
      habitId: 'h_save_ticket',
      promise: null,
      mid: {
        texts: [
          '在站台等 28 路，猫蹲在我旁边；车没来，我先把蛋挞袋口捏紧了。',
          '一个老旅人在站台翻地图，我凑过去看了一眼；看不懂，但看得很认真。',
        ],
        caption: '里斯本 · 站台上的 28 路',
      },
    },
  },

  /* ── 伊斯坦布尔：渡轮 / 猫 / 市场；小吃芝麻圈；前提「渡轮末班要开了，猫上了船」 ── */
  istanbul: {
    1: {
      title: '伊斯坦布尔 · 末班渡轮',
      lines: [
        '末班渡轮要开了，一只猫先跳上了船；售票员看了一眼，没赶它，只朝我伸手要票。',
        '渡轮在两岸之间来回，我站在船边，把芝麻圈举高了一点，怕猫够着。',
        '售票员说猫坐船不用票，我说那我的票能不能也免了；他笑了，没理我。',
        '船靠岸的时候，猫先下去了；我跟着它走，芝麻圈留了半圈，没舍得吃完。',
      ],
      note: '头一趟到伊斯坦布尔，末班渡轮差点没赶上；猫比我熟门熟路，先占了船边的位置。芝麻圈很香，我嘴上说一般，屑掉了一路。',
      caption: '渡轮上，猫和芝麻圈都在我手边',
      filter: 'dusk',
      objectId: 'ticket',
      friendId: 'ferry_clerk',
      guestId: null,
      habitId: 'h_istanbul',
      promise: null,
      mid: {
        texts: [
          '在渡轮上站着，船在两岸之间来回；我把芝麻圈掰成两半，一半留着，一半先吃了。',
          '市场里人挤人，我护着芝麻圈走；一只猫从脚边过去，我让了让，差点撞到摊子。',
        ],
        caption: '伊斯坦布尔 · 渡轮上',
      },
    },
    2: {
      title: '伊斯坦布尔 · 渡轮来回',
      lines: [
        '这回不赶末班船了；我坐在渡轮上，看它在两岸之间来回，手里攥着芝麻圈纸袋。',
        '售票员认出我了，指了指船边的位置；我一看，猫已经在那儿了。',
        '市场里，一只小狗跟了我半条街；我撕了点芝麻圈给它，它闻了闻，没吃，我只好自己吃了。',
        '船到对岸，我没下；跟着船又坐了一趟，售票员看了我一眼，没说什么。',
      ],
      note: '又来伊斯坦布尔，这回没赶末班船。渡轮来回的时候，我数了两遍，还是没数清它到底靠了几次岸；猫在船边睡得比我踏实。',
      caption: '渡轮上，纸袋攥在手里',
      filter: 'warm',
      objectId: 'paper_bag',
      friendId: 'ferry_clerk',
      guestId: 'little_dog',
      habitId: null,
      promise: { id: 'promise-istanbul', text: '下次来伊斯坦布尔，要坐一趟不赶末班的渡轮，看猫在两岸之间来回。' },
      mid: {
        texts: [
          '坐在渡轮上，两岸来来回回；我没急着下船，芝麻圈先吃了一半。',
          '市场里的小狗一直跟着我，我走它走，我停它停；最后它在纸袋前坐下了。',
        ],
        caption: '伊斯坦布尔 · 市场边上',
      },
    },
    3: {
      title: '伊斯坦布尔 · 船边的老位置',
      lines: [
        '渡轮售票员这回没等我开口，就递了张票过来；我说还没想好去哪，他指了指船边——猫已经在那儿了。',
        '猫在船边占了个位置；我坐过去，它往旁边挪了挪，尾巴搭在我的鞋上。',
        '市场里那个卖芝麻圈的摊子，见我走近就多装了一个；我说吃不完，手已经伸过去了。',
        '一枚硬币在找零的时候滚到脚边；我捡起来，摊主摆手说不用还，我就收着了。',
      ],
      note: '伊斯坦布尔来了几趟，售票员都认得我了，猫也认得船边那个位置。芝麻圈还是那么香，我每次都说吃不完，每次都没剩。',
      caption: '船边，猫把尾巴搭在我鞋上',
      filter: 'dusk',
      objectId: 'coin',
      friendId: 'ferry_clerk',
      guestId: 'old_traveler',
      habitId: 'h_sniff_first',
      promise: null,
      mid: {
        texts: [
          '在渡轮上和一个老旅人聊天，他说他坐过很多次这趟船；我数了数，我好像也坐了不少回。',
          '一枚硬币在口袋里硌着我；我掏出来看了半天，又放回口袋。',
        ],
        caption: '伊斯坦布尔 · 渡轮船边',
      },
    },
  },

  /* ── 开普敦：桌山 / 企鹅 / 码头；小吃烤玉米；前提「风太大，企鹅的帽子飞了」 ── */
  capetown: {
    1: {
      title: '开普敦 · 桌山的云',
      lines: [
        '风太大，一只企鹅的帽子飞了；我追了两步捡起来，放在离它不远的石头上，没敢再靠近。',
        '桌山的顶被云盖住了；我仰着头看了半天，只看清云在动。',
        '码头的渔夫分了我半根烤玉米；我说不饿，啃得比谁都快。',
        '海边捡了枚小贝壳，贴在耳朵上听；里面只有风声，没有海。',
      ],
      note: '头一趟到开普敦，风大得能把帽子掀了；我追了一顶不属于我的帽子。烤玉米很烫，我左手换右手，没舍得放下。',
      caption: '桌山被云盖住，码头风很大',
      filter: 'none',
      objectId: 'shell',
      friendId: 'dock_fisher',
      guestId: null,
      habitId: 'h_capetown',
      promise: null,
      mid: {
        texts: [
          '码头的风很大，我按着头套走路；渔夫在那边笑，我假装没看见。',
          '桌山又被云盖住了；我在山脚下站了一会儿，决定先去找点热的吃。',
        ],
        caption: '开普敦 · 码头，风很大',
      },
    },
    2: {
      title: '开普敦 · 云散开了一会儿',
      lines: [
        '这回桌山的云散开了一会儿；我赶紧看，等看清了，云又合上了。',
        '码头渔夫忙着理网，我在旁边坐下，把烤玉米吃完了才想起没问他吃不吃；他摆摆手，塞了张旧票根给我，说夹书里正好。',
        '一只小狗在码头转悠，盯着我手里的烤玉米；我掰了几粒给它，它闻了闻，吃了。',
        '企鹅远远地站在岸边；这回没戴帽子，我看了两眼，没过去。',
      ],
      note: '又来开普敦，风还是有，但没把帽子再吹跑。桌山露了一下脸，我算是看清了；烤玉米还是烫，我还是没等。',
      caption: '桌山露出来的一小会儿',
      filter: 'faded',
      objectId: 'ticket',
      friendId: 'dock_fisher',
      guestId: 'little_dog',
      habitId: null,
      promise: { id: 'promise-capetown', text: '下次来开普敦，要挑个云散开的时候，看清桌山的顶，再吃一根烤玉米。' },
      mid: {
        texts: [
          '在码头坐着，看渔夫理网；风把网吹起来一点，我按着头套，怕它飞。',
          '桌山上的云一开一合；我举着头看了半天，脖子有点酸，也没舍得低头。',
        ],
        caption: '开普敦 · 桌山脚下的码头',
      },
    },
    3: {
      title: '开普敦 · 风停之前',
      lines: [
        '风把我的头套吹歪了，我干脆没扶；反正扶正了还得歪。',
        '码头渔夫说，云散了就看得见桌山的顶；我等到云散了，看见的比想的还大。',
        '岸边有两只企鹅远远走过；没戴帽子，走得比我还稳。',
        '一根羽毛落在码头边，不知道是什么鸟的；我捡起来举给渔夫看，他摆摆手说留着吧。',
      ],
      note: '开普敦来了几趟，风还是那样，我习惯先按住头套再说话。桌山露脸的时候，我正好在码头；羽毛带走了，轻得差点忘在口袋里。',
      caption: '码头上，羽毛举在手里',
      filter: 'dusk',
      objectId: 'feather',
      friendId: 'dock_fisher',
      guestId: 'pigeon',
      habitId: 'h_check_bag',
      promise: null,
      mid: {
        texts: [
          '码头边的栏杆上落着一只鸟，我走近一步，它退一步；我停下，它也停下。',
          '把包里的东西摸了一遍：票根、贝壳、半根烤玉米；我安心坐下，等云散。',
        ],
        caption: '开普敦 · 码头栏杆边',
      },
    },
  },

  /* ── 马拉喀什：市场 / 花园 / 香料；小吃烤杏仁；前提「市场收摊了，香料还没买」 ── */
  marrakech: {
    1: {
      title: '马拉喀什 · 收摊的市场',
      lines: [
        '市场收摊了，香料还没买；我在摊子之间走，鼻子比脚先急。',
        '香料堆成小山，摊主说收摊了也能闻；我凑过去，闻了很久，忘了自己是来买的。',
        '他抓了一把烤杏仁塞给我；我说不饿，手已经接住了。',
        '纸袋里装了点香料，我一路闻，舍不得把袋口扎死，又怕洒。',
      ],
      note: '头一趟到马拉喀什，市场收摊了，香料没买全；摊主抓了把烤杏仁给我，我嘴上说不用，手没空着。',
      caption: '收摊的市场，纸袋抱在怀里',
      filter: 'warm',
      objectId: 'paper_bag',
      friendId: 'spice_seller',
      guestId: null,
      habitId: 'h_marrakech',
      promise: null,
      mid: {
        texts: [
          '市场里香料摊一个挨一个，我站在最香的那家前面，走不动道。',
          '纸袋里的香料味一路跟着我；走过花园门口，我停下来闻了闻，差点分不清。',
        ],
        caption: '马拉喀什 · 香料摊前',
      },
    },
    2: {
      title: '马拉喀什 · 收摊前',
      lines: [
        '这回赶在收摊前到了；香料摊主正在把香料堆成小山，我排在第一个。',
        '他每种都让我闻；我闻了一圈，最后挑了闻着最让人饿的那一种。',
        '花园门口一只小狗蹲着，鼻子一抽一抽；我蹲下陪它闻了一会儿，才想起香料还拎在手里。',
        '找零的时候多出一枚硬币，摊主说收摊了懒得数，让我拿着。',
      ],
      note: '又来马拉喀什，这回没空手走。香料买齐了，摊主多送了一小撮，说摆着闻着就想起市场；我嘴上说太客气，纸袋口系得很紧。',
      caption: '花园长椅上，纸袋放在脚边',
      filter: 'warm',
      objectId: 'coin',
      friendId: 'spice_seller',
      guestId: 'little_dog',
      habitId: null,
      promise: { id: 'promise-marrakech', text: '下次来马拉喀什，要赶在收摊前把香料买齐，再跟摊主多聊两句。' },
      mid: {
        texts: [
          '花园的长椅有点凉，我坐着闻手里的香料；一只小狗在门口探头，又缩回门后。',
          '市场收摊前的最后一阵最热闹；我护着纸袋往里挤，鼻子里全是味儿。',
        ],
        caption: '马拉喀什 · 花园门口',
      },
    },
    3: {
      title: '马拉喀什 · 香料堆成小山',
      lines: [
        '香料摊主老远就朝我招手；我走过去，他先抓了一把烤杏仁放在我手心里。',
        '市场里的香料还是堆成小山；我这回能认出两三样，摊主笑我「就知道吃」。',
        '花园的墙边有个老旅人在写东西；我路过，他抬头让我坐，我就坐了。',
        '一条布带子系在纸袋上，摊主说这样好认；我低头看了看，确实，隔着人群也能找到自己的袋子。',
      ],
      note: '马拉喀什来了几趟，收摊的时间还是记不牢；好在摊主认得我，我也认得他的香料堆。纸袋上系了布带子，走再远也不会拿错。',
      caption: '香料堆旁，纸袋系着布带子',
      filter: 'dusk',
      objectId: 'ribbon',
      friendId: 'spice_seller',
      guestId: 'old_traveler',
      habitId: 'h_extra_ask',
      promise: null,
      mid: {
        texts: [
          '市场里人声混着香料味，我站在摊子前，把烤杏仁一颗颗数着吃。',
          '花园门口有个老旅人坐着歇脚；我分了他几颗烤杏仁，他没客气，我也没客气。',
        ],
        caption: '马拉喀什 · 市场边上',
      },
    },
  },

  /* ── 墨西哥城：市场 / 壁画 / 玉米；小吃玉米饼；前提「市场要收摊了，玉米还没买」 ── */
  mexicocity: {
    1: {
      title: '墨西哥城 · 玉米饼摊',
      lines: [
        '市场要收摊了，玉米还没买；我在摊子前转，闻着味更急了。',
        '玉米饼摊到处都是；我挑了人最多的那家，排到一半，队尾正好挨着市场阿姨的摊子。',
        '市场阿姨往我手里塞了个玉米饼，说收摊前最后一个；我嘴上说太烫，先咬了一口。她顺手把小票也塞给我，说收摊了留着没用。',
        '壁画墙上的颜色，比我想的重；我站在前面看了一会儿，玉米饼差点凉了。',
      ],
      note: '头一趟到墨西哥城，市场差点收摊，玉米饼倒是吃上了。阿姨说我是今天最后一个客人，我嘴上说那多不好意思，手已经又伸过去了。',
      caption: '市场收摊前，玉米饼捧在手里',
      filter: 'warm',
      objectId: 'receipt',
      friendId: 'market_auntie',
      guestId: null,
      habitId: 'h_mexicocity',
      promise: null,
      mid: {
        texts: [
          '在壁画墙前站着，手里还攥着半个玉米饼；颜色太满，眼睛不知道往哪儿放。',
          '市场里玉米饼摊到处都是，我挨个闻过去；最后在一家冒热气的摊前站住了。',
        ],
        caption: '墨西哥城 · 壁画墙前',
      },
    },
    2: {
      title: '墨西哥城 · 壁画前面',
      lines: [
        '这回赶在收摊前到了；市场阿姨还在，玉米饼还在，我松了口气。',
        '壁画前面有人拍照，我蹲在旁边看了一会儿；一只鸽子落在我脚边等掉渣，等了半天，什么也没等到。',
        '阿姨问我要不要多来一点；我说随便，她笑了一下，给得一点不随便。',
        '阿姨摊子角落有只巴掌大的小猫摆件，尾巴补过；我多看了两眼，她说喜欢就拿去。',
      ],
      note: '又来墨西哥城，市场还没收摊。阿姨这次没塞给我最后一个，塞了两个；我说吃不完，她说吃不完就兜着走。',
      caption: '市场摊子边，小猫摆件放在手边',
      filter: 'warm',
      objectId: 'toy_cat',
      friendId: 'market_auntie',
      guestId: 'pigeon',
      habitId: null,
      promise: { id: 'promise-mexicocity', text: '下次来墨西哥城，要赶在市场收摊前，带一份玉米饼，再听阿姨讲两句。' },
      mid: {
        texts: [
          '在市场里挤着，阿姨隔着两个摊子朝我招手；我挤过去，她先递了张纸巾。',
          '一只鸽子在棚顶等我掉渣；我吃得很小心，还是掉了一点。',
        ],
        caption: '墨西哥城 · 市场棚下',
      },
    },
    3: {
      title: '墨西哥城 · 市场收摊前',
      lines: [
        '市场阿姨把我当熟人介绍了；隔壁摊的人问我想吃什么，我说都行，最后端上来一堆。',
        '玉米饼趁热吃最好；我学旁边的人卷起来，第一次卷散了，第二次才像样。',
        '纸袋被油浸出一点印子，我叠平了夹进本子里；阿姨说一个袋子有什么好留的，我说闻着香。',
        '一只小狗在收摊的摊子之间钻来钻去；我把最后一口玉米饼分给它，它一口就没了。',
      ],
      note: '墨西哥城来了几趟，市场还是那个市场，阿姨还是那个阿姨。玉米饼要趁热，这个我记住了；纸袋没舍得扔，夹在本子里，翻开就有油香。',
      caption: '收摊的市场，纸袋叠好了',
      filter: 'faded',
      objectId: 'paper_bag',
      friendId: 'market_auntie',
      guestId: 'little_dog',
      habitId: 'h_paper_bag',
      promise: null,
      mid: {
        texts: [
          '在收摊的市场里绕了一圈，纸袋已经叠好了；阿姨在收棚子，我在旁边等她收完。',
          '壁画前面的人散了；我站在墙前看最后一眼，玉米饼的油印留在纸袋上。',
        ],
        caption: '墨西哥城 · 收摊的市场',
      },
    },
  },

  /* ── 纽约：地铁 / 书店 / 披萨；小吃披萨；前提「地铁末班要开了」 ── */
  newyork: {
    1: {
      title: '纽约 · 末班地铁',
      lines: [
        '地铁末班要开了；站台上有卖艺的人，我站着听了一会儿，票根攥在手里，差点忘了进站。',
        '书店老板在门口探头，说再不走就赶不上末班；我手里还夹着一本书，没舍得放。',
        '老板说那本书先替我留着，我嘴上说不用，出门就后悔了。',
        '披萨盒在车厢里香得过分；旁边的人看了我两眼，我假装在看线路图。',
      ],
      note: '头一趟到纽约，书店和地铁都没逛够；末班车倒是赶上了。披萨盒抱在怀里，我一路没舍得打开，怕一打开就停不下来。',
      caption: '站台上，卖艺的人还没收摊',
      filter: 'dusk',
      objectId: 'ticket',
      friendId: 'bookstore_owner',
      guestId: null,
      habitId: 'h_newyork',
      promise: null,
      mid: {
        texts: [
          '在地铁站里听卖艺的人唱了一会儿；末班车来了，我听完这一句才动身。',
          '书店里翻了半天，挑中一本，又放回书架；老板说给我留着，我说不用，脚没往门口走。',
        ],
        caption: '纽约 · 地铁站台',
      },
    },
    2: {
      title: '纽约 · 书店的旧钥匙',
      lines: [
        '书店老板把那本书从柜台底下拿出来，说给我留的；我嘴上说没让留，手接得很快。',
        '书店老板又递给我一把旧钥匙，说柜台下面那个抽屉坏了，钥匙一直没用上；我收下了。',
        '卖艺的人不在站台；换了一只猫蹲在柱子边，我蹲在它旁边一起等车。',
        '地铁进站的时候风很大，猫耳朵动了一下；我站起来，它没跟。',
      ],
      note: '又来纽约，书店老板还认得我；那本书买下来了，还多了一把旧钥匙。披萨还是站着吃最香，地铁进站的风还是那么大。',
      caption: '书店柜台边，旧钥匙放在书上',
      filter: 'warm',
      objectId: 'key',
      friendId: 'bookstore_owner',
      guestId: 'station_cat',
      habitId: null,
      promise: { id: 'promise-newyork', text: '下次来纽约，要在书店多坐一会儿，再坐一趟不赶末班的地铁。' },
      mid: {
        texts: [
          '在书店里站着翻书，老板没催；闻到外面飘进来的披萨味，我把书合上了。',
          '地铁站台的风把我的头套吹得贴在脸上；猫在柱子边蹲着，我学它，也蹲了一会儿。',
        ],
        caption: '纽约 · 书店门口',
      },
    },
    3: {
      title: '纽约 · 站台和窗边',
      lines: [
        '地铁站的台阶，我一级一级数上去；数到一半被人流带乱，只好从头再数。',
        '书店窗边空了出来；我坐过去，老板说我今天来得巧，我说是闻着披萨味找来的。',
        '一只鸽子落在站台广告牌上，盯着我手里的披萨盒；我把盒子往怀里收了收。',
        '披萨盒底压着一张小票，我叠好夹进书里；书店老板说这有什么好留的，我说看着饿。',
      ],
      note: '纽约来了几趟，地铁的台阶还是数不清，书店的窗边倒是坐上了。卖艺的人还在唱，我每次都说只听一句；披萨盒每次都没剩下什么。',
      caption: '书店窗边，小票夹在书页里',
      filter: 'warm',
      objectId: 'receipt',
      friendId: 'bookstore_owner',
      guestId: 'pigeon',
      habitId: 'h_count_stairs',
      promise: null,
      mid: {
        texts: [
          '在书店窗边坐着，翻两页书，闻一下外面的披萨味；两样都没耽误。',
          '站台上卖艺的人换了一首慢的；我靠着柱子听，末班车进站了才走。',
        ],
        caption: '纽约 · 书店窗边',
      },
    },
  },

  /* ── 利马：雾 / 海 / 大玉米；小吃大玉米；前提「雾太大，渔船还没回」 ── */
  lima: {
    1: {
      title: '利马 · 海边的雾',
      lines: [
        '雾太大，渔船还没回；我在海边站着，连自己的脚都快看不清。',
        '渔夫在岸边理网，说利马的海边常常有雾；我问他船什么时候靠岸，他说雾散了就看得见。',
        '他掰了半根大玉米给我；我捧着，先闻了闻，才想起自己还没吃东西。',
        '雾把声音都闷住了；我听见海浪拍岸，比看见的还清楚。脚边捡了枚贝壳，雾里看不清花纹，我摸了两遍才放进口袋。',
      ],
      note: '头一趟到利马，海边的雾比我想的厚；渔船没等到，大玉米先吃上了。渔夫说我站得离水太近，我往后退了半步，又站回原地。',
      caption: '雾里的海边，贝壳在手里',
      filter: 'faded',
      objectId: 'shell',
      friendId: 'lima_fisher',
      guestId: null,
      habitId: 'h_lima',
      promise: null,
      mid: {
        texts: [
          '海边的雾把远处的船都收起来了；我坐在岸上，听浪一阵一阵，差点睡着。',
          '渔夫递给我一根大玉米，热乎的；我抱着它，雾好像也没那么凉了。',
        ],
        caption: '利马 · 雾里的海边',
      },
    },
    2: {
      title: '利马 · 等雾散',
      lines: [
        '这回雾散了一会儿；渔船靠岸的时候，渔夫朝我招了招手，我差点没认出来。',
        '他分了我一根大玉米，比上回的长；我说吃不完，他说吃不完就慢慢吃。',
        '一只鸽子落在码头边，啄我掉下的玉米粒；我蹲下看它，它也不怕。',
        '明信片上的海是晴的；我拿在手里，觉得还是眼前有雾的好。',
      ],
      note: '又来利马，雾还是大，渔船总算靠了岸。渔夫说我这次站得稳了，我说是玉米吃多了压秤；大玉米留了半根，没舍得一下吃完。',
      caption: '码头边，明信片和半根玉米',
      filter: 'faded',
      objectId: 'postcard',
      friendId: 'lima_fisher',
      guestId: 'pigeon',
      habitId: null,
      promise: { id: 'promise-lima', text: '下次来利马，要等雾散一点，再看一眼渔船靠岸，吃一根大玉米。' },
      mid: {
        texts: [
          '在码头边坐着，雾散了一点；我数着靠岸的船，数到第二艘就数乱了。',
          '一只鸽子在我脚边转，我掰了几粒玉米给它；它吃得很急，我吃得慢。',
        ],
        caption: '利马 · 码头边',
      },
    },
    3: {
      title: '利马 · 雾里的船声',
      lines: [
        '雾还是大，我不急了；站在海边先听，听见船声，再往码头走。',
        '渔夫今天不忙，教我看网上的结；我学了半天，只打了个死结。',
        '一个老旅人坐在岸边，说他也是来等雾散的；我说雾散了船就来了，他说他就是坐坐。',
        '码头的地图被风吹破了一角；我捡起来，折好放进包里，反正我认路靠鼻子。',
      ],
      note: '利马来了几趟，雾还是说合就合；我不再伸着脖子找船了，先听，再慢慢走。渔夫说我现在像个等船的人，我说我本来就是来吃玉米的。',
      caption: '雾里的码头，半根玉米递过去',
      filter: 'dusk',
      objectId: 'map_scrap',
      friendId: 'lima_fisher',
      guestId: 'old_traveler',
      habitId: 'h_slow_at_water',
      promise: null,
      mid: {
        texts: [
          '在码头边蹲着看网上的结，风把雾吹开一条缝；我抬头看，船影正从缝里过来。',
          '雾里的声音都闷闷的；我把大玉米揣在怀里，慢慢走，先听再迈步。',
        ],
        caption: '利马 · 雾里的码头',
      },
    },
  },

  /* ── 里约热内卢：海 / 山 / 音乐；小吃芝士面包球；前提「雨太大，海滩收了」 ── */
  rio: {
    1: {
      title: '里约 · 雨里的海滩',
      lines: [
        '雨太大，海滩收了；我站在沙滩边上，鞋里已经进了一点水。',
        '海滩小贩推着车从我面前过，我把最后一份芝士面包球包圆了；他笑我运气好。附近有音乐声漏出来，我脚跟着点了两下，又停住。',
        '山从城市里长出来；我抬头看，雨把山顶遮了一半，另一半还在。',
        '一枚纽扣掉在沙滩上，被雨冲得发亮；我捡起来，不知道是谁的，先收着。',
      ],
      note: '头一趟到里约，雨把海滩收了，倒把芝士面包球留给了我。小贩说我运气好，我嘴上说一般，嘴里还咬着最后一个。',
      caption: '雨里的海滩，面包球纸袋攥在手里',
      filter: 'rain',
      objectId: 'button',
      friendId: 'beach_vendor',
      guestId: null,
      habitId: 'h_rio',
      promise: null,
      mid: {
        texts: [
          '雨把海滩的椅子都收起来了，我在屋檐下站着；面包球还是热的，这就不算白来。',
          '山从城市里长出来，雨里看着更近；我数着山尖，数到第三座就忘了。',
        ],
        caption: '里约 · 雨里的海滩',
      },
    },
    2: {
      title: '里约 · 雨停以后',
      lines: [
        '这回雨停了；海滩重新摆开，我在同一辆小车前又买了一份芝士面包球。',
        '海滩小贩说今天人多，让我往边上站；我站过去，正好能看见山从城市里长出来。',
        '一个老旅人坐在沙滩上听音乐；我坐过去，他挪了挪，给我让出一块干的地方。',
        '一条布带子不知谁落在沙滩上，被风吹到我脚边；我捡起来，系在包上。',
      ],
      note: '又来里约，雨停了，海滩比上次热闹。音乐声从山脚下飘过来，我脚跟着点，这回没装没事；面包球我吃了两份，还是不嫌多。',
      caption: '雨停后的海滩，山在远处',
      filter: 'warm',
      objectId: 'ribbon',
      friendId: 'beach_vendor',
      guestId: 'old_traveler',
      habitId: null,
      promise: { id: 'promise-rio', text: '下次来里约，要等雨停，再去海边听一会儿音乐，吃一份芝士面包球。' },
      mid: {
        texts: [
          '雨停了一会儿，海滩上的人慢慢多起来；我坐在干的地方，听山脚下的音乐，脚没忍住。',
          '海滩小贩今天忙得很，我站在边上等；等的时候，把山从头到尾看了一遍。',
        ],
        caption: '里约 · 雨停后的海滩',
      },
    },
    3: {
      title: '里约 · 山脚下的音乐',
      lines: [
        '山从城市里长出来；这回我没急着看山，先在音乐里站了一会儿。',
        '海滩小贩收摊前把最后两个芝士面包球塞给我；我说吃不完，他说那正好分一个给别人。',
        '一只小狗在沙滩上追自己的影子；我笑得面包球差点掉地上，它跑过来，我分它半个。',
        '一张地图碎片被风吹到脚边，上面画着山和海；我看了看，觉得还是眼前的好看。',
      ],
      note: '里约来了几趟，雨停不停我已经不担心了；海滩收了就等，摆开了就吃。音乐响起来的时候，我脚还是会点；面包球还是会分出去半个，分完又有点心疼。',
      caption: '沙滩上，小狗和半个面包球',
      filter: 'dusk',
      objectId: 'map_scrap',
      friendId: 'beach_vendor',
      guestId: 'little_dog',
      habitId: 'h_share_bite',
      promise: null,
      mid: {
        texts: [
          '坐在沙滩边听音乐，一只小狗在人群里钻来钻去；我把面包球举高了一点，怕它撞掉。',
          '山从城市里长出来，云从山那边过来；我看了看天，决定再听一首。',
        ],
        caption: '里约 · 沙滩边',
      },
    },
  },

  /* ── 墨尔本：巷子 / 咖啡 / 电车；小吃拉明顿蛋糕；前提「咖啡店打烊了，杯子还没还」 ── */
  melbourne: {
    1: {
      title: '墨尔本 · 巷子里的咖啡店',
      lines: [
        '咖啡店打烊了，杯子还没还；我站在巷口，手里那只杯子有点凉。',
        '巷子里的咖啡店一家挨一家；我顺着味走，走到咖啡师那家，门已经关了一半。',
        '咖啡师接过杯子看了看，说这只本来就有缺口，不用还了；我说那不行，他说那就当送我的。',
        '他顺手塞了块拉明顿蛋糕给我；我说太甜，吃到最后一口才承认正好。',
      ],
      note: '头一趟到墨尔本，咖啡店打烊了，杯子倒是有了着落；咖啡师说这只缺口杯留着也是留着。拉明顿蛋糕太甜，我嘴上嫌弃，屑都没剩。',
      caption: '巷子里的咖啡店，门关了一半',
      filter: 'warm',
      objectId: 'chipped_cup',
      friendId: 'barista',
      guestId: null,
      habitId: 'h_melbourne',
      promise: null,
      mid: {
        texts: [
          '在巷子里走，咖啡店的灯一家一家亮起来；我顺着味走，走得很慢，怕走过头。',
          '咖啡店门关了一半，咖啡师还在里面擦杯子；我举了举手里的杯子，他朝我点头。',
        ],
        caption: '墨尔本 · 巷子里的咖啡店',
      },
    },
    2: {
      title: '墨尔本 · 巷口的电车',
      lines: [
        '这回赶在打烊前到了；咖啡师给我留了靠窗的位置，杯子里还冒着热气。',
        '拉明顿蛋糕卖到最后，盘子里就剩一块；咖啡师说给我留着，我说那多不好意思，纸袋已经递过去了。',
        '电车站台上蹲着一只猫，我蹲下去看它，差点错过一班车。',
        '一张电车票攥在手里，边角被捏出了折痕；我夹进本子里，没舍得扔。',
      ],
      note: '又来墨尔本，这回没踩着打烊的点。咖啡师说巷子里的店一家一个脾气，我说我只认这一家；拉明顿蛋糕还是甜，我这次没嫌。',
      caption: '靠窗的位置，电车票夹在本子里',
      filter: 'warm',
      objectId: 'ticket',
      friendId: 'barista',
      guestId: 'station_cat',
      habitId: null,
      promise: { id: 'promise-melbourne', text: '下次来墨尔本，要赶在打烊前到，坐在巷子里好好喝一杯，不再踩着关门点。' },
      mid: {
        texts: [
          '坐在靠窗的位置，看巷子里的人来来去去；杯子空了，我没急着走。',
          '电车站台上蹲着一只猫，我蹲在它旁边一起等；车来了，它没动，我也没动。',
        ],
        caption: '墨尔本 · 靠窗的位置',
      },
    },
    3: {
      title: '墨尔本 · 巷子尽头',
      lines: [
        '巷子尽头新开了一家咖啡店；我探头看了一眼，还是拐回了咖啡师那家。',
        '咖啡师又塞给我一块拉明顿蛋糕，说这回别再说太甜；我说不说了，咬了一口，还是甜。',
        '一只小狗在巷口转悠，看见我就跟上来；我进店，它蹲在门口，我出来，它还在。',
        '借来的东西我都记着还；纸袋被蛋糕屑弄得有点油，我叠好塞进包里，留着装点别的。',
      ],
      note: '墨尔本来了几趟，巷子还是那几条，咖啡师还是那个咖啡师。拉明顿蛋糕还是甜，我还是会先说太甜；电车还是从巷口过，我还是会看一眼。',
      caption: '巷口，小狗蹲在门口等',
      filter: 'dusk',
      objectId: 'paper_bag',
      friendId: 'barista',
      guestId: 'little_dog',
      habitId: 'h_return_thing',
      promise: null,
      mid: {
        texts: [
          '巷口的咖啡店越来越熟，我闭着眼都能找到门；今天没闭眼，怕撞到门口的小狗。',
          '咖啡师在擦最后一只杯子，我把纸袋折好放在台面上；拉明顿蛋糕的屑留在袋底。',
        ],
        caption: '墨尔本 · 巷口的小狗',
      },
    },
  },

  /* ── 悉尼：港 / 桥 / 海；小吃帕夫洛娃；前提「渡轮末班要开了」 ── */
  sydney: {
    1: {
      title: '悉尼 · 从桥下过',
      lines: [
        '渡轮末班要开了，我踩点跳上船，票根还攥在手里；渡轮船长看了我一眼，说下次早点。',
        '渡轮从桥下过，我站在船边仰着头看；头套差点掉进海里。',
        '渡轮船长说桥看了这么多年也没看腻；我说我是头一回，他说那更得多看两眼。',
        '帕夫洛娃是船长推荐的口味；我买了一小块，说太甜，吃得比谁都快。',
      ],
      note: '头一趟到悉尼，差一点没赶上末班渡轮；船从桥下过去的时候，我仰着头，忘了嚼嘴里的帕夫洛娃。渡轮船长说下次早点，我说下次看情况。',
      caption: '渡轮从桥下过，票根攥在手里',
      filter: 'dusk',
      objectId: 'ticket',
      friendId: 'ferry_captain',
      guestId: null,
      habitId: 'h_sydney',
      promise: null,
      mid: {
        texts: [
          '渡轮从桥下过的时候，我仰着头看，脖子有点酸；船一拐弯，桥就到了身后。',
          '船长说帕夫洛娃要趁新鲜吃；我端着盒子站在甲板上，风差点把它吹跑。',
        ],
        caption: '悉尼 · 渡轮甲板上',
      },
    },
    2: {
      title: '悉尼 · 桥底下',
      lines: [
        '这回不赶末班船了；船从桥下过的时候，我站在船尾，一直看到桥缩成一条线。',
        '渡轮船长认出我了，说今天不催我；我说本来也没打算踩点，他笑了一下。',
        '一只鸽子落在船舷上，跟了半程；我掰了点帕夫洛娃给它，它没吃，我也没勉强。',
        '港边的座位空着；我坐下来，买了张明信片，背面印着桥。',
      ],
      note: '又来悉尼，这回船坐得从容。桥从头顶过的时候，我没仰头，怕脖子酸；渡轮船长说我看桥的样子像看一个老朋友，我说是老对手，每次都让我仰脖子。',
      caption: '船尾，桥慢慢缩成一条线',
      filter: 'warm',
      objectId: 'postcard',
      friendId: 'ferry_captain',
      guestId: 'pigeon',
      habitId: null,
      promise: { id: 'promise-sydney', text: '下次来悉尼，要坐一班不赶末班的渡轮，从桥底下慢慢穿过去。' },
      mid: {
        texts: [
          '站在船尾看桥，海风把明信片吹得直响；我用下巴压住它，腾出手扶头套。',
          '一只鸽子落在船舷上，歪头看我手里的帕夫洛娃；我们互相看了一会儿，谁也没动。',
        ],
        caption: '悉尼 · 船尾看桥',
      },
    },
    3: {
      title: '悉尼 · 港边的老位置',
      lines: [
        '渡轮船长远远地朝我抬了抬下巴，算是打过招呼；我挑了能看见桥的那一边站定。',
        '一个老旅人靠在栏杆上，说这桥他看了很多年；我说我才看了几回，还没看够。',
        '海边的摊子收得差不多了；我在沙滩边上捡了枚小贝壳，壳里还带着一点沙。',
        '票根塞进包侧袋，和上回那张放在一起；渡轮船长说再攒几张就能当书签用。',
      ],
      note: '悉尼来了几趟，末班船的点我摸得差不多了；船长不催我了，我也不踩点了。桥还是那座桥，从底下过的时候，我还是会抬头。',
      caption: '港边，贝壳放在票根旁边',
      filter: 'dusk',
      objectId: 'shell',
      friendId: 'ferry_captain',
      guestId: 'old_traveler',
      habitId: 'h_save_ticket',
      promise: null,
      mid: {
        texts: [
          '在船尾吹风，包侧袋里的票根被吹得直响；我按了一下，没舍得换地方站。',
          '老旅人靠在栏杆上，给我指桥的哪一段最好看；我顺着他指的方向看，头套被风吹歪了。',
        ],
        caption: '悉尼 · 港边栏杆',
      },
    },
  },
});

/* ══════════════════════════════════════════════════════════════════════════
 * 三、标准城派生模板（88 城）
 *
 * 标准城没有专属故事：标题/标签句用「标签类型」模板，短句里固定带上
 * 城市前提（premise）与见闻（fact），所以每座城的内容都由它自己的数据长出来。
 * 新标签若没有对应类型，会落到 general（不插标签）——测试会守住「每个标签都出现」。
 * ══════════════════════════════════════════════════════════════════════════ */

/** 标签 → 类型。覆盖 core/cities.js 现有 100 城用到的全部标签。 */
const TAG_TYPE = Object.freeze({
  // 水边 / 过水
  海: 'water', 河: 'water', 湖: 'water', 港: 'water', 湾: 'water', 水: 'water',
  运河: 'water', 温泉: 'water', 浴场: 'water', 喷泉: 'water', 外滩: 'water', 桥: 'water',
  // 天气
  雨: 'weather', 雾: 'weather', 雪: 'weather', 风: 'weather', 热: 'weather',
  // 天象
  极光: 'sky', 星空: 'sky', 日落: 'sky',
  // 市场
  市场: 'market', 夜市: 'market', 集市: 'market', 鱼市: 'market', 熟食中心: 'market',
  // 便利店 / 桑拿
  便利店: 'store', 桑拿: 'sauna',
  // 吃的 / 喝的 / 咖啡馆
  生煎: 'eat', 面食: 'eat', 米粉: 'eat', 面包: 'eat', 热狗: 'eat', 披萨: 'eat', 玉米: 'eat', 小吃: 'eat',
  咖啡: 'drink', 茶: 'drink',
  咖啡馆: 'cafe',
  // 书与展馆
  书店: 'books', 碑林: 'books', 博物馆: 'books',
  // 交通
  地铁: 'transit', 电车: 'transit', 火车: 'transit', 渡轮: 'transit', 缆车: 'transit', 吉普尼: 'transit', 热气球: 'transit',
  摩托: 'ride', 自行车: 'ride',
  // 高处
  山: 'climb', 山坡: 'climb', 坡: 'climb', 城墙: 'climb', 城堡: 'climb', 穹顶: 'climb',
  塔: 'climb', 双子塔: 'climb', 山城: 'climb', 火山: 'climb', 高原: 'climb',
  // 手艺
  陶: 'craft', 蜡染: 'craft', 木偶: 'craft', 皮具: 'craft', 玻璃: 'craft', 灯笼: 'craft',
  裁缝: 'tailor',
  // 地标 / 建筑
  风宫: 'landmark', 金字塔: 'landmark', 砖楼: 'landmark', 宫: 'landmark', 组屋: 'landmark',
  建筑: 'landmark', 壁画: 'landmark', 瓷砖: 'landmark', 墙: 'landmark', 门: 'landmark',
  // 庙宇/纪念地（只在外面看，不写仪式与祭祀物）
  寺庙: 'temple', 庙: 'temple', 神庙: 'temple', 婆罗浮屠: 'temple',
  // 自然
  公园: 'nature', 稻田: 'nature', 雨林: 'nature', 花园: 'nature', 沙漠: 'nature',
  橙树: 'tree', 岛: 'island', 猴: 'animal',
  // 演出
  音乐: 'music', 弗拉门戈: 'show', 探戈: 'show', 电影: 'show',
  // 街巷
  弄堂: 'street', 老城: 'street', 巷子: 'street', 街: 'street', 街区: 'street',
  骑楼: 'street', 地下街: 'street', 古城: 'street',
  // 其它
  石: 'stone', 香料: 'smell',
  色彩: 'vibe', 蓝白: 'vibe', 粉城: 'vibe', 设计: 'vibe', 高迪: 'vibe', 世界尽头: 'vibe',
});

/**
 * 标签在句子里的说法（让「在…前/在…上/看人做…」读得通顺）。
 * 只改写语序，不新增事实；所有说法都包含原标签（测试会检查）。
 */
const TAG_PHRASE = Object.freeze({
  石: '石头',
  岛: '岛上',
  猴: '猴子',
  热: '热天',
  陶: '陶器',
  门: '老城门前',
  墙: '墙前',
  宫: '宫门口',
  组屋: '组屋楼下',
  风宫: '风宫前',
  金字塔: '金字塔前',
  砖楼: '砖楼前',
  建筑: '建筑前',
  壁画: '壁画前',
  瓷砖: '瓷砖墙前',
});

function phraseOf(tag) {
  return TAG_PHRASE[tag] || tag;
}

/** 标题模板：{tag} 用 phraseOf(tag) 替换。 */
const TYPE_TITLE = Object.freeze({
  water: '在{tag}边上的一会儿',
  weather: '赶上{tag}的一会儿',
  sky: '等{tag}的一会儿',
  market: '在{tag}里转的一会儿',
  store: '在{tag}里转的一会儿',
  sauna: '在{tag}里坐的一会儿',
  eat: '冲着{tag}去的一会儿',
  drink: '一杯{tag}的工夫',
  cafe: '在咖啡馆坐的一会儿',
  books: '在{tag}里待的一会儿',
  transit: '坐{tag}的一会儿',
  ride: '看{tag}的一会儿',
  climb: '上{tag}的一会儿',
  craft: '在{tag}摊前站的一会儿',
  tailor: '在{tag}铺前站的一会儿',
  landmark: '在{tag}站了一会儿',
  temple: '在{tag}外面站了一会儿',
  nature: '在{tag}里待的一会儿',
  tree: '在{tag}下站了一会儿',
  island: '在{tag}待了一会儿',
  animal: '看{tag}的一会儿',
  music: '听音乐的一会儿',
  show: '看{tag}的一会儿',
  street: '逛{tag}',
  stone: '在{tag}上坐了一会儿',
  smell: '闻到{tag}的一会儿',
  vibe: '看{tag}的一会儿',
  general: '路上的一会儿',
});

/** 标签句（每条都带 {tag}，用 phraseOf(tag) 替换）。 */
const TYPE_LINES = Object.freeze({
  water: [
    '在{tag}边上站了一会儿；风把水汽推过来，我闻了闻，不能吃。',
    '在{tag}边上走了一段，脚步慢下来；嘴上说看腻了，眼睛没挪开。',
    '在{tag}边上蹲了一会儿，看水面的光晃来晃去；腿麻了才站起来。',
    '在{tag}边上，我把包挪到身前；怕吃的掉进去，也怕自己看入神。',
  ],
  weather: [
    '碰上了{tag}，我嘴上嫌麻烦；其实心里觉得，来都来了。',
    '{tag}没拦住我；我把包抱紧了一点，继续走。',
    '这里的{tag}，比我想的实在；我站了一会儿，认了。',
    '本来想躲开{tag}，结果躲着躲着，看到了别的。',
  ],
  sky: [
    '等{tag}的时候，我没催，也没走；头套被风吹歪了，懒得扶。',
    '{tag}出来的时候，我先想到的是：还好没走。',
    '看着{tag}，我站了很久；想找句话说，最后只是把包放下来坐了一会儿。',
    '别人都在拍{tag}，我也举了手，又放下了；拍不出来，看看就行。',
  ],
  market: [
    '在{tag}里转了两圈，手里没买什么，眼睛先吃饱了。',
    '{tag}的摊子挨着摊子；我每样都问了价，最后挑了最香的那家。',
    '在{tag}里挤了一圈，头套差点被挤歪；我扶正了，继续闻。',
    '逛{tag}的诀窍是先看别人手里拿着什么；我现学的，学得挺快。',
  ],
  store: [
    '在{tag}里转了两圈，货架上的东西每样都想拿，最后只拿了一瓶水。',
    '在{tag}门口站了一会儿；里面的灯很亮，我在亮处把口袋里的零钱数了一遍。',
    '在{tag}里，我假装只是躲雨，其实把货架从头看到尾。',
    '在{tag}里买了瓶水，拧开喝了一口；不是渴，是怕待会儿看到吃的拿不动。',
  ],
  sauna: [
    '在{tag}里坐了一会儿，热气把眼睛糊住了；我闭着眼，脑子里全是吃的。',
    '在{tag}里待了一会儿，出来的时候浑身松了；风一吹，又饿了。',
    '在{tag}里，我坐着不动，汗自己往下走；我想的是等会儿吃什么。',
    '在{tag}里待着，一开始嫌热，后来懒得动；出来的时候，脚底是轻的。',
  ],
  eat: [
    '冲着{tag}去的；排到我的时候，嘴上说随便来一份，手比嘴先指了最大那份。',
    '{tag}端上来，我先闻了两下才动嘴；吃完说「还行」，人没挪窝。',
    '吃{tag}的时候我很少说话；今天破例，说了句「再来一份」。',
    '为了{tag}多走了一段路；到了才发现，排队的不止我一个。',
  ],
  drink: [
    '点了{tag}，嘴上说一般，杯子先见了底。',
    '手里捧着{tag}，我走得很慢；凉了就不划算了。',
    '喝{tag}的时候，我先吹了两下；嘴上说不烫，舌头诚实。',
    '{tag}的味道，第一口没喝出来，后面几口才舍不得喝完。',
  ],
  cafe: [
    '在{tag}里坐了很久，杯子空了也没走；我不是舍不得杯子，是舍不得这个位置。',
    '在{tag}里挑了个靠里的位置；坐下了才发现，能看见门口所有人。',
    '在{tag}里点了一杯最便宜的，坐得比谁都久；店员看了我两眼，没赶我。',
    '在{tag}里，我把杯子转了两圈，等它凉一点；等到最后，一口喝完才走。',
  ],
  books: [
    '在{tag}里待得最久；看没看懂两说，反正不想走。',
    '在{tag}里，我放慢脚步一件件看；没记住几个名字，但站得比平时久。',
    '逛{tag}的时候，我装模作样地看得很认真；其实一半时间在听旁边的人讲哪件最好看。',
    '在{tag}里，我说话声都小了；走路也慢，怕碰倒什么。',
  ],
  transit: [
    '坐{tag}的时候，我挑了个靠边的位置；嘴上说都一样，其实想看风景。',
    '等{tag}的时候，我把票根捏在手里；车来了，反而有点舍不得上。',
    '在{tag}上，我一路都在看外面；到了才发现，手里攥着的票根都皱了。',
    '坐{tag}之前，我先问了句「往哪边开」；问完才觉得，哪边都行。',
  ],
  ride: [
    '路上{tag}很多，我站在路边看了一会儿；没敢试，怕把吃的颠出来。',
    '这里的{tag}比人走得还快；我往边上让了让，顺手按住了头套。',
    '看见一辆{tag}从面前过去，我下意识摸了摸头套；风倒是没把我吹动。',
    '在路边数{tag}，数到一半就数乱了；算了，反正也数不完。',
  ],
  climb: [
    '上{tag}的时候，我数着路，数乱了两回，干脆不数了。',
    '上{tag}之前，我先摸了摸包里的吃的；还好，都还在。',
    '在{tag}上待了一会儿；风大，我把吃的按住，先看远处。',
    '从{tag}上下来，腿有点软；我嘴上说还行，坐着歇了好一会儿。',
  ],
  craft: [
    '在{tag}的摊子前站了一会儿，看人家手上的活；没说话，看了很久。',
    '看人做{tag}，比看成品还有意思；我站着看，忘了本来要去买吃的。',
    '摊子上的{tag}，我拿起来又放下；不是不喜欢，是包里已经塞满了。',
    '在{tag}摊前蹲了一会儿，看颜色一样一样摆开；我没砍价，就是舍不得走。',
  ],
  tailor: [
    '在{tag}铺前站了一会儿，看人家手上的针线；没说话，看了很久。',
    '裁缝铺里挂着做好的衣裳，我看了两眼，没进去；怕进去就想做一身。',
    '路过{tag}铺，我放慢了脚步；不是想买，是喜欢看人把布变成衣裳。',
    '在{tag}铺门口站了一会儿，布从架子上垂下来；我伸手摸了一下，又缩回手。',
  ],
  landmark: [
    '在{tag}站了一会儿；嘴上说「就这」，其实看了不止一遍。',
    '别人在{tag}拍照，我蹲在旁边看；看别人摆姿势，比看景还有意思。',
    '在{tag}多站了一会儿，腿有点酸；值不值我说不好，反正没白站。',
    '在{tag}看了半天，没看出门道；好看是真的，看不懂也是真的。',
  ],
  temple: [
    '在{tag}外面站了一会儿，脚步放轻了；没多说话，看了一会儿天和影子。',
    '路过{tag}，我在外面站了一会儿；没有进去，也没拍照，就觉得该安静一会儿。',
    '在{tag}外面，我把头套扶正了，站了一会儿；人不少，我往边上让了让。',
    '在{tag}外面站了一会儿，听见风从那边过来，脚步也跟着慢了。',
  ],
  nature: [
    '在{tag}里待到不想走；没什么大事，就是走路慢了，喘气也慢了。',
    '在{tag}里，我找了个地方坐下；坐着坐着，把包里的吃的摸出来吃了。',
    '进了{tag}，我走得很慢；不是怕迷路，是舍不得走快。',
    '在{tag}里，我听见的风跟城里不一样；说不上哪不一样，就是多站了一会儿。',
  ],
  tree: [
    '在{tag}下站了一会儿，花香落了一身；我拍了拍，又舍不得拍干净。',
    '在{tag}下站着，风一过，花落了一地；我绕着走，怕踩到，又忍不住多看了两眼。',
    '在{tag}下站了一会儿，头顶上都是花；我仰头看，差点忘了还要找吃的。',
    '在{tag}下蹲了一会儿，捡了一朵落花夹进本子里；花瓣太软，我夹得小心翼翼。',
  ],
  island: [
    '在{tag}走了一圈，路不宽，走两步就能看见水；我走得很慢，怕错过什么。',
    '在{tag}，风比岸上大；我把头套按紧了一点，又觉得挺值。',
    '上岛的时候，船票被风吹得直响；我按住票，也按住了头套。',
    '在{tag}待了一会儿，四面都是水；我看了半天，只想起一件事：等会儿吃什么。',
  ],
  animal: [
    '在{tag}边上站了一会儿，看它们上蹿下跳；我头套都没它们灵活。',
    '有只{tag}坐在路中间，我绕了半步，它看了我一眼，没动。',
    '看{tag}看了半天，差点想把手里的吃的递过去；想了想，自己吃了。',
    '在{tag}边上，我学它们蹲了一会儿；腿麻了，它们还精神着。',
  ],
  music: [
    '有{tag}的地方，我脚就挪不动；嘴上说吵，耳朵先竖起来了。',
    '{tag}响起来的时候，我正低头吃东西；抬头一看，周围的人都跟着晃。',
    '听完一段{tag}，我站着没动；不是听懂了，是还没听够。',
    '别人在听{tag}，我在看他们；看了一会儿，自己也听进去了。',
  ],
  show: [
    '看{tag}的时候，我忘了吃东西；等回过神来，手里那点已经凉了。',
    '看{tag}看到一半，脚趾头先跟着动；我赶紧按住，怕踢到前排。',
    '看{tag}，我看得入神；散场的时候，还有点舍不得站起来。',
    '看{tag}之前，我买了一份吃的；结果一直看到结束才想起来吃。',
  ],
  street: [
    '逛{tag}的时候，拐了两个弯又绕回原地；我假装是故意的。',
    '逛{tag}的时候，我走得很慢；不是看风景，是在找哪家店门口排队。',
    '逛{tag}的时候，我东张西望；头套转得比脖子勤，差点撞到人。',
    '逛{tag}，我闻着味走；哪边香往哪边拐，最后拐进了一家小店。',
  ],
  stone: [
    '在{tag}上坐了一会儿，烫得又站起来；嘴上说没事，步子快了。',
    '在{tag}边上蹲了一会儿，看太阳把影子挪过去；腿麻了才起来。',
    '在{tag}旁歇脚，凉的那一面刚好；我坐着，把包里的吃的又摸了一遍。',
    '在{tag}上坐了一会儿，热得又换了个边；换完发现，两边一样烫。',
  ],
  smell: [
    '闻到{tag}的味道，我顺着味走了半条街；没买，先闻了个够。',
    '{tag}的摊子前，我站了很久；摊主问要不要，我说再看看，鼻子没舍得走。',
    '在{tag}堆前站着，我一闻就饿；明明刚吃过，闻着闻着又觉得能再来一顿。',
    '买了一点{tag}，纸袋口扎好又解开；不是要闻，是怕买少了。',
  ],
  vibe: [
    '冲着{tag}来的，到了以后才发现，光看不够，还得走进去。',
    '来之前我最想弄清楚的就是{tag}；来了以后，先弄清楚的是哪家好吃。',
    '别人怎么形容{tag}我不管，反正我站在这儿看了好一会儿。',
    '在{tag}面前，我词穷了；憋了半天，只憋出一句「真好看」。',
  ],
  general: [
    '冲着新鲜来的；到了却先被别的东西勾住脚。',
    '这里我说不上来哪里好；反正站着站着，就不想走了。',
    '来之前没想太多；到了以后，先找的是吃的。',
    '这一趟没白走；具体哪里好，我也说不太清。',
  ],
});

/** 标准城的小物件池（按标签类型；seed 决定本趟带哪件）。 */
const TYPE_OBJECTS = Object.freeze({
  water: ['shell', 'ticket', 'postcard', 'coin'],
  weather: ['postcard', 'pressed_leaf', 'ticket', 'feather'],
  sky: ['postcard', 'coin', 'feather', 'pressed_leaf'],
  market: ['paper_bag', 'receipt', 'coin', 'ribbon'],
  store: ['receipt', 'paper_bag', 'coin', 'button'],
  sauna: ['coin', 'button', 'ribbon', 'ticket'],
  eat: ['receipt', 'paper_bag', 'coin', 'button'],
  drink: ['receipt', 'paper_bag', 'coin', 'postcard'],
  cafe: ['receipt', 'paper_bag', 'postcard', 'coin'],
  books: ['postcard', 'pressed_leaf', 'ribbon', 'ticket'],
  transit: ['ticket', 'bus_ticket', 'map_scrap', 'receipt'],
  ride: ['ticket', 'map_scrap', 'coin', 'ribbon'],
  climb: ['ticket', 'pressed_leaf', 'feather', 'coin'],
  craft: ['ribbon', 'button', 'coin', 'pressed_leaf'],
  tailor: ['ribbon', 'button', 'coin', 'postcard'],
  landmark: ['postcard', 'ticket', 'coin', 'button'],
  temple: ['postcard', 'ticket', 'map_scrap', 'coin'],
  nature: ['pressed_leaf', 'shell', 'feather', 'button'],
  tree: ['pressed_leaf', 'feather', 'button', 'coin'],
  island: ['shell', 'postcard', 'map_scrap', 'feather'],
  animal: ['feather', 'pressed_leaf', 'button', 'coin'],
  music: ['ticket', 'button', 'coin', 'ribbon'],
  show: ['ticket', 'button', 'ribbon', 'postcard'],
  street: ['button', 'key', 'coin', 'map_scrap'],
  stone: ['coin', 'button', 'ticket', 'pressed_leaf'],
  smell: ['paper_bag', 'coin', 'ribbon', 'postcard'],
  vibe: ['postcard', 'ribbon', 'button', 'map_scrap'],
  general: ['ticket', 'postcard', 'pressed_leaf', 'coin'],
});

/** 标签类型 → 承诺池（promise，按 cityId 稳定选取；都带 {name}）。 */
const TYPE_PROMISES = Object.freeze({
  water: ['下次来{name}，想在水边多坐一会儿，等天色变一变。'],
  weather: ['下次来{name}，想再看一次{tag}里的样子，多站一会儿。', '下次来{name}，要赶在{tag}来之前到，先转一圈。'],
  sky: ['下次来{name}，想再等一次{tag}，不催也不走。'],
  market: ['下次来{name}，要空着肚子逛{tag}，从头吃到尾。'],
  store: ['下次来{name}，想再进{tag}转一圈，这回把想拿的都记下来。'],
  sauna: ['下次来{name}，想再进{tag}坐一会儿，出来再吃点热的。'],
  eat: ['下次来{name}，要留出空肚子给{tag}，不吃别的。'],
  drink: ['下次来{name}，想再点一杯{tag}，坐着喝完再走。'],
  cafe: ['下次来{name}，想再在咖啡馆坐很久，杯子空了也不急着走。'],
  books: ['下次来{name}，想在{tag}里多待一会儿，把没看完的看完。'],
  transit: ['下次来{name}，想坐{tag}多绕一段，不急着下。'],
  ride: ['下次来{name}，想再看一会儿{tag}，这回不躲着它们。'],
  climb: ['下次来{name}，想再上一次{tag}，这回慢慢走。'],
  craft: ['下次来{name}，想再看一会儿人做{tag}，不急着走。'],
  tailor: ['下次来{name}，想再在{tag}铺门口看一会儿，不急着走。'],
  landmark: ['下次来{name}，想再在{tag}多站一会儿，把没看够的看够。'],
  temple: ['下次来{name}，想再在{tag}外面安静站一会儿，不赶路。'],
  nature: ['下次来{name}，想在{tag}里多走一圈，把这条路走熟。'],
  tree: ['下次来{name}，想再在{tag}下站一会儿，等风把花吹下来。'],
  island: ['下次来{name}，想在{tag}多待一会儿，看够了再走。'],
  animal: ['下次来{name}，想再看一会儿{tag}，不伸手，就看着。'],
  music: ['下次来{name}，想再听一会儿音乐，站着听完再走。'],
  show: ['下次来{name}，想再看一场{tag}，这回买靠前一点的位置。'],
  street: ['下次来{name}，想再逛一遍{tag}，拐进没走过的那条。'],
  stone: ['下次来{name}，想再在{tag}上坐一会儿，这回挑个不烫的时候。'],
  smell: ['下次来{name}，想再闻一次{tag}，顺便买一点带走。'],
  vibe: ['下次来{name}，想再看看{tag}，这回多待一会儿。'],
  general: ['下次来{name}，想再多走一走，把没看够的看够。'],
});

/** 本地朋友之后，标准城常碰到的客人候选（按城市标签亲和度挑；都没沾边就随机）。 */
const GUEST_IDS = Object.freeze(['station_cat', 'pigeon', 'little_dog', 'old_traveler']);
const GUEST_TAG_HINTS = Object.freeze({
  station_cat: ['地铁', '电车', '火车', '渡轮', '缆车', '吉普尼', '热气球', '港', '桥'],
  pigeon: ['公园', '市场', '夜市', '集市', '桥', '河', '湖', '岛', '城墙', '老城', '街', '广场'],
  little_dog: ['巷子', '弄堂', '街', '街区', '市场', '夜市', '集市', '码头', '海', '山', '坡', '老城', '骑楼', '古城'],
  old_traveler: ['海', '山', '沙漠', '高原', '世界尽头', '极光', '星空', '湖', '河', '岛', '公园', '城墙', '城堡', '渡轮', '桥'],
});

/** 通用习惯（标准城与深度城 stage 3 用；顺序固定）。 */
const GENERIC_HABIT_IDS = Object.freeze([
  'h_sniff_first', 'h_share_bite', 'h_save_ticket', 'h_extra_ask', 'h_check_bag',
  'h_paper_bag', 'h_count_stairs', 'h_hold_umbrella', 'h_slow_at_water', 'h_return_thing',
]);

const STD_PREMISE_REACTIONS = Object.freeze([
  '碰上了：{premise}我没走，先看了一会儿。',
  '这一趟：{premise}我嘴上说「算了」，脚没动。',
  '本来只想随便转转：{premise}我多待了一会儿，才想起还没吃东西。',
]);

const STD_FACT_ECHOES = Object.freeze([
  '我记下了：{fact}',
  '后来我才知道：{fact}',
  '看来的确是这样：{fact}',
]);

const STD_NOTES = Object.freeze({
  1: [
    '头一趟到{name}，我装得很镇定；其实闻到什么都想凑近看看。',
    '{name}比我想的耐看。我先不急着下结论，等把想吃的都看一遍再说。',
    '第一趟到{name}，包里空着一半；我打算先把它装满再讲别的。',
  ],
  2: [
    '又来{name}。路比上次熟，嘴还是那么硬。',
    '再来{name}，没上次那么慌；至少知道哪条路能闻到吃的。',
    '这回在{name}，我没急着看新鲜；先去了上次没舍得进的那条路。',
  ],
  3: [
    '在{name}转过几回，这趟像回一个去过的地方；脚步慢了，鼻子还是灵。',
    '又到{name}。该看的差不多看过了；我还是绕去了最惦记的那一处。',
    '{name}来过几趟，路熟了些；嘴上说不新鲜了，出门前还是把包理了两遍。',
  ],
});

const STD_CAPTIONS = Object.freeze([
  '{name}，拍歪了一点',
  '手抖了一下，没拍全。',
  '头套歪了，没扶。',
  '光刚好，我站得不太刚好。',
  '留个证据：我来过{name}。',
  '没拍到的，我都记在包里了。',
]);

const STD_MID_TEXTS = Object.freeze([
  '在{name}，{tag}还没看够；我先找了个地方歇脚，顺便闻闻附近有什么吃的。',
  '到了{name}，{tag}比照片里实在；我站了一会儿，才想起找吃的。',
  '在{name}的街头，我正惦记着{tag}；先不急着赶路，多闻两下再说。',
  '在{name}，我走得很慢；{tag}是一回事，路上闻到的味儿是另一回事。',
]);

const STD_MID_HOT = Object.freeze([
  '在{name}，热得我走两步就想找阴凉；先歇一会儿，等鼻子缓过来。',
  '到了{name}，热天比照片里还实在；我先找了个阴凉，再想别的。',
]);

const STD_MID_CAPTIONS = Object.freeze([
  '{name} · 歇一会儿',
  '{name} · 还没走到下一处',
  '{name} · 先站一会儿',
  '{name} · 路上的风',
]);

/** 标准城中途明信片用（标签的随口说法，不改写地名）。 */
const MID_PHRASE = Object.freeze({
  石: '石头',
  热: '热天',
  岛: '岛',
  门: '老城门',
  猴: '猴子',
  陶: '陶器',
});

const ALLOWED_FILTERS = Object.freeze(['none', 'warm', 'rain', 'dusk', 'faded']);
const TILTS = Object.freeze([-2.2, -1.7, -1.2, -0.7, 0.7, 1.2, 1.7, 2.2]);

/* ══════════════════════════════════════════════════════════════════════════
 * 四、纯选择函数
 * ══════════════════════════════════════════════════════════════════════════ */

/** FNV-1a 32 位：与 core/travel-plan.js / second-life.js 同款，纯整数运算。 */
function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function pick(list, n) {
  const arr = Array.isArray(list) && list.length ? list : [''];
  return arr[((Math.floor(n) % arr.length) + arr.length) % arr.length];
}

function normSeed(seed) {
  return seed === undefined || seed === null ? '' : String(seed);
}

/** stage 清洗：非数字/0 → 1；大于 3 → 3；字符串数字也认。 */
function normStage(stage) {
  const n = Math.floor(Number(stage));
  if (!Number.isFinite(n)) return 1;
  return Math.max(1, Math.min(3, n));
}

function normCityId(cityId) {
  return typeof cityId === 'string' ? cityId.trim() : '';
}

/** 只认 cities.js 里真实存在、且 id 对得上的城；`__proto__` / `constructor` 这类原型键一律不算。 */
function cityFor(cityId) {
  const id = normCityId(cityId);
  if (!id) return null;
  const c = cityById(id);
  return c && typeof c.id === 'string' && c.id === id && Array.isArray(c.tags) ? c : null;
}

function normKeepsake(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  return s;
}

/** 被借走的旧物：按 id 找名字（兼容 'ticket' 与 'keepsake:ticket'；找不到就给通用呼应）。 */
function keepsakeEcho(raw) {
  const given = normKeepsake(raw);
  if (!given) return null;
  const stem = given.startsWith('keepsake:') ? given.slice(9).trim() : given;
  const def = Object.prototype.hasOwnProperty.call(SL_OBJECTS, stem) ? SL_OBJECTS[stem] : null;
  const name = def ? def.name : '';
  return {
    raw: given,
    name,
    line: name
      ? ('门口放着的' + name + '，我带着走了一路；没弄丢，就是旧了一点。')
      : '门口放着的旧东西，我带着走了一路；没弄丢，就是旧了一点。',
    note: name
      ? ('门口放着的' + name + '，我一路带着，没丢。')
      : '门口放着的旧东西，我一路带着，没丢。',
  };
}

function tiltFor(cityId, stage, seedKey) {
  const h = hash32(String(cityId) + ':' + String(stage) + ':' + seedKey + ':tilt');
  return pick(TILTS, h);
}

function typeOf(tag) {
  return Object.prototype.hasOwnProperty.call(TAG_TYPE, tag) ? TAG_TYPE[tag] : 'general';
}

function standardFilter(city, type, h) {
  const tags = Array.isArray(city.tags) ? city.tags : [];
  if (tags.includes('雨')) return 'rain';
  if (tags.includes('雾') || tags.includes('雪')) return 'faded';
  if (type === 'sky' || type === 'show' || type === 'music') return 'dusk';
  if (type === 'eat' || type === 'drink' || type === 'cafe' || type === 'market' || type === 'tree') return 'warm';
  return pick(['none', 'warm', 'dusk', 'faded'], h >>> 4);
}

/** 标准城：按标签亲和度挑一位客人（4 个客人之一，必有）。 */
function guestForStandard(city, seedKey) {
  const tags = Array.isArray(city.tags) ? city.tags : [];
  const h = hash32(String(city.id) + ':' + seedKey + ':guest');
  let bestScore = -1;
  let tied = [];
  for (const id of GUEST_IDS) {
    const hints = GUEST_TAG_HINTS[id] || [];
    let score = 0;
    for (const t of tags) if (hints.includes(t)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      tied = [id];
    } else if (score === bestScore) {
      tied.push(id);
    }
  }
  return pick(tied, h >>> 3);
}

/** 标准城：从标签类型挑一份承诺（按 cityId 稳定，不随 seed 变，避免同城换文本）。 */
function promiseForStandard(city, type, tag) {
  const pool = TYPE_PROMISES[type] || TYPE_PROMISES.general;
  const idx = hash32(String(city.id) + ':promise');
  const tpl = pick(pool, idx);
  return {
    id: 'promise-' + city.id,
    text: tpl.replace('{name}', city.name).replace('{tag}', phraseOf(tag)),
  };
}

/** 标准城：本趟带回来的物件（标签类型池 + seed）。 */
function objectForStandard(city, type, stage, seedKey) {
  const pool = TYPE_OBJECTS[type] || TYPE_OBJECTS.general;
  const h = hash32(String(city.id) + ':' + String(stage) + ':' + seedKey + ':obj');
  const id = pick(pool, h);
  return Object.prototype.hasOwnProperty.call(SL_OBJECTS, id) ? id : 'ticket';
}

/** 标准城：本趟的小习惯（stage 3 必给；stage 1/2 约三分之一概率给）。 */
function habitForStandard(city, stage, seedKey) {
  const h = hash32(String(city.id) + ':' + String(stage) + ':' + seedKey + ':habit');
  if (stage === 3 || h % 3 === 0) return pick(GENERIC_HABIT_IDS, h >>> 2);
  return null;
}

/* ── friendForCity ───────────────────────────────────────────────────────── */

/**
 * 该城的本地朋友（12 个深度城之一）；没有就返回 null。
 * 返回 SL_FRIENDS 里的同一个对象（只读）。
 */
export function friendForCity(cityId) {
  const id = normCityId(cityId);
  if (!id) return null;
  for (const friend of Object.values(SL_FRIENDS)) {
    if (!friend || friend.guest) continue;
    if (friend.cityId === id) return friend;
  }
  return null;
}

/* ── 深度城 / 标准城材料 ─────────────────────────────────────────────────── */

/** 深度城归来材料。 */
function buildDeepReturn(city, stage, seedKey, takenKeepsakeId) {
  const moment = SL_CITY_MOMENTS[city.id][stage];
  const h = hash32(city.id + ':' + stage + ':' + seedKey + ':ret');
  const drop = h % moment.lines.length;
  const base = moment.lines.filter((_, i) => i !== drop).slice(0, 3);
  const echo = keepsakeEcho(takenKeepsakeId);

  let lines = base;
  let note = moment.note;
  if (echo) {
    // 呼应旧物：保留开头与收尾，把中间一条换成旧物；便条上加一句。
    lines = [base[0], echo.line, base[2] || base[base.length - 1]];
    note = moment.note + echo.note;
  }

  const photo = {
    filter: ALLOWED_FILTERS.includes(moment.filter) ? moment.filter : 'warm',
    tilt: tiltFor(city.id, stage, seedKey),
    caption: moment.caption,
    friendId: moment.friendId,
  };
  if (moment.guestId) photo.guestId = moment.guestId;

  const out = {
    title: moment.title,
    lines,
    note,
    photo,
    objectId: moment.objectId,
    friendId: moment.friendId,
  };
  if (moment.guestId) out.guestId = moment.guestId;
  if (moment.habitId) out.habitId = moment.habitId;
  if (moment.promise) out.promise = { id: moment.promise.id, text: moment.promise.text };
  if (echo) out.usedKeepsakeId = echo.raw;
  return out;
}

/** 标准城归来材料（标签 / 前提 / 见闻派生）。 */
function buildStandardReturn(city, stage, seedKey, takenKeepsakeId) {
  const tags = Array.isArray(city.tags) && city.tags.length ? city.tags : ['街角'];
  const hRet = hash32(city.id + ':' + stage + ':' + seedKey + ':ret');
  const tag = pick(tags, hRet);
  const phrase = phraseOf(tag);
  const type = typeOf(tag);

  const titleTpl = TYPE_TITLE[type] || TYPE_TITLE.general;
  const title = city.name + ' · ' + titleTpl.replace('{tag}', phrase);

  // 城市前提照原样落进短句；唯一一处改写：霍巴特的前提「港口的帆船回来了」→「回港了」，
  // 只换一个说法（船回港＝船回来，不新增事实），好让短句里不出现「回来」两个字。
  const premise = String((city.premises && city.premises[0]) || ('到了' + city.name + '，先四处看看。'))
    .replace(/回来了/g, '回港了');
  const fact = String((city.facts && city.facts[0]) || (city.name + '有它自己的样子。'));

  const premiseLine = pick(STD_PREMISE_REACTIONS, hRet >>> 2)
    .replace('{premise}', premise);
  const tagLine = pick(TYPE_LINES[type] || TYPE_LINES.general, hRet >>> 5)
    .replace('{tag}', phrase);
  const factLine = pick(STD_FACT_ECHOES, hRet >>> 8)
    .replace('{fact}', fact);

  const base = [premiseLine, tagLine, factLine];
  const echo = keepsakeEcho(takenKeepsakeId);
  let lines = base;
  let note = pick(STD_NOTES[stage] || STD_NOTES[1], hash32(city.id + ':' + stage + ':' + seedKey + ':note'))
    .replace('{name}', city.name);
  if (echo) {
    lines = [base[0], echo.line, base[2]];
    note = note + echo.note;
  }

  const caption = pick(STD_CAPTIONS, hash32(city.id + ':' + stage + ':' + seedKey + ':cap'))
    .replace('{name}', city.name);
  const guestId = guestForStandard(city, seedKey);

  const photo = {
    filter: standardFilter(city, type, hRet),
    tilt: tiltFor(city.id, stage, seedKey),
    caption,
    guestId,
  };

  const out = {
    title,
    lines,
    note,
    photo,
    objectId: objectForStandard(city, type, stage, seedKey),
    friendId: null,
    guestId,
  };
  const habitId = habitForStandard(city, stage, seedKey);
  if (habitId) out.habitId = habitId;
  if (stage === 2) out.promise = promiseForStandard(city, type, tag);
  if (echo) out.usedKeepsakeId = echo.raw;
  return out;
}

/** 不认识的 cityId：不抛错，给一份干净、合法、可展示的兜底。 */
function buildUnknownReturn(stage, seedKey, takenKeepsakeId) {
  const h = hash32('?:' + stage + ':' + seedKey + ':ret');
  const objectIds = Object.keys(SL_OBJECTS);
  const objectId = pick(objectIds, h);
  const guestId = pick(GUEST_IDS, h >>> 4);
  const echo = keepsakeEcho(takenKeepsakeId);
  const base = [
    '到了一个叫不出名字的地方；路牌看不懂，闻着味儿就走了进去。',
    '没记清地名，只记住了风的方向和哪家店在排队。',
    '包里的东西多了一件；说不清是哪来的，反正没白走。',
  ];
  const lines = echo ? [base[0], echo.line, base[2]] : base;
  const note = '到了一个叫不出名字的地方。地名没记住，吃的味道倒记住了。' + (echo ? echo.note : '');
  const photo = {
    filter: 'faded',
    tilt: tiltFor('?', stage, seedKey),
    caption: '路上的一会儿，拍得有点糊',
    guestId,
  };
  const out = {
    title: '路上 · 说不清是哪',
    lines,
    note,
    photo,
    objectId,
    friendId: null,
    guestId,
  };
  if (echo) out.usedKeepsakeId = echo.raw;
  return out;
}

/**
 * 归来材料（§6）。
 * @param {{cityId?:string, stage?:number, seed?:any, takenKeepsakeId?:string}} [input]
 * @returns {{
 *   title:string, lines:string[], note:string,
 *   photo:{filter:string, tilt:number, caption:string, friendId?:string, guestId?:string},
 *   objectId:string, friendId:string|null, guestId?:string, habitId?:string,
 *   promise?:{id:string, text:string}, usedKeepsakeId?:string,
 * }}
 */
export function buildReturnMaterial(input) {
  const args = input && typeof input === 'object' ? input : {};
  const city = cityFor(args.cityId);
  const stage = normStage(args.stage);
  const seedKey = normSeed(args.seed);
  const taken = normKeepsake(args.takenKeepsakeId);
  if (!city) return buildUnknownReturn(stage, seedKey, taken);
  if (SL_CITY_MOMENTS[city.id]) return buildDeepReturn(city, stage, seedKey, taken);
  return buildStandardReturn(city, stage, seedKey, taken);
}

/** 深度城的中途明信片。 */
function buildDeepMid(city, stage, seedKey) {
  const mid = SL_CITY_MOMENTS[city.id][stage].mid;
  const h = hash32(city.id + ':mid:' + stage + ':' + seedKey);
  return { text: pick(mid.texts, h), caption: mid.caption };
}

/** 标准城的中途明信片（标签 + 城市名派生；不写归期）。 */
function buildStandardMid(city, stage, seedKey) {
  const tags = Array.isArray(city.tags) && city.tags.length ? city.tags : ['街角'];
  const h = hash32(city.id + ':mid:' + stage + ':' + seedKey);
  const tag = pick(tags, h);
  const midTag = MID_PHRASE[tag] || tag;
  const pool = tag === '热' ? STD_MID_HOT : STD_MID_TEXTS;
  const text = pick(pool, h >>> 2)
    .replace('{name}', city.name)
    .replace('{tag}', midTag);
  const caption = pick(STD_MID_CAPTIONS, h >>> 6).replace('{name}', city.name);
  return { text, caption };
}

/**
 * 途中明信片材料（§6）。
 * @param {{cityId?:string, stage?:number, seed?:any}} [input]
 * @returns {{text:string, caption:string}}
 */
export function buildMidMaterial(input) {
  const args = input && typeof input === 'object' ? input : {};
  const city = cityFor(args.cityId);
  const stage = normStage(args.stage);
  const seedKey = normSeed(args.seed);
  if (!city) {
    const h = hash32('?:mid:' + stage + ':' + seedKey);
    const texts = [
      '在一个叫不出名字的地方歇脚；风不一样，别的还说不好。',
      '路上停了一会儿；没记清地名，先记住了闻到的味道。',
    ];
    return { text: pick(texts, h), caption: '路上 · 歇脚' };
  }
  if (SL_CITY_MOMENTS[city.id]) return buildDeepMid(city, stage, seedKey);
  return buildStandardMid(city, stage, seedKey);
}
