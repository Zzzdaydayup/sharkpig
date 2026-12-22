/**
 * core/second-life-charm-lore.js —— V7 「邮局上新 / 本周小报」的静态内容层
 *
 * 64 只小生灵 / 小物 / 贴纸各有一段小传（story），16 只 SSR 另有一句「邮差便笺」（note）；
 * 再按 7 天桶（与扭蛋 UP 同一个 epoch 切法）派生一份「本周小报」：
 *   - 本期 UP = 当期 SSR（与 featuredCharmId(now) 完全一致）；
 *   - 本周新到 = 3 只：一只非当期 SSR + 一只 SR + 一只 R（按桶轮换，不重复）；
 *   - 刊头 / 导语 / 尾花 / 署名 随桶轮换，不读时钟、不掷随机、不碰 IO。
 *
 * 纯函数：同一个 now / id 永远得到同一份结果；坏 now 当 0（第 0 桶 = 糖霜云）。
 * 本模块只负责「内容 + 只读派生」，不参与抽卡概率 / 保底 / 邮票 / 发奖；
 * second-life-view.js 把它投影进 capsules.catalog[].lore/note 与 capsules.weekly。
 * 文案只写慢日子、邮局、旅途里的小事；不写现实人物、宗教、政治或敏感话题。
 */

import {
  SSR_CHARM_IDS, SR_CHARM_IDS, R_CHARM_IDS, CHARM_BY_ID, CAPSULE_RULES, featuredCharmId,
} from './second-life-capsules.js';

/** 小报署名（固定）。 */
export const WEEKLY_SIGN = '慢递邮局 · 夜班邮差';

/* ── 64 只小传（id → 1–2 句；SSR 50–90 字 / SR 28–60 字 / R 短句 14–38 字）────────── */

const LORE_ROWS = [
  // ── SSR 16 ──
  ['cloud', '它住在邮局屋檐的瓦楞上，把一整片海的水汽含在嘴里，等谁家的窗台落定了灰尘，才肯下三分钟糖霜似的小雨。雨停时，玻璃上还粘着几粒没化开的甜。'],
  ['moon_cat', '白天，它把尾巴借给邮差当书签；夜里才跳上窗台，替所有没写完的信守着半块月亮。你听见的呼噜声，是它在给远方的回信打拍子。'],
  ['crane', '它送信从不走直线，总绕去河边看一会儿落日，再把折皱的纸角一点点抚平。信封上偶尔多出一枚湿漉漉的爪印，那是它想说：我也到过那里。'],
  ['sun_lamp', '每天傍晚，它都要晃到邮局门口，替晚归的邮差把台阶烘暖。灯罩里的光不烫手，像一小碗蜂蜜水，专治夜里那些写着写着就叹气的信。'],
  ['dew', '清晨它蹲在邮局门口的草叶上，替每封刚塞进邮筒的信滚一圈亮晶晶的露水。太阳一出来它就躲进叶影里，只留下一串湿漉漉的脚印和清香。'],
  ['star_snail', '它爬得极慢，慢到可以把一整夜的星光都收进壳里，再沿着邮筒背后那条青苔小路留下细细的银霜。偶尔抬头，一颗流星刚好落在触角上打盹。'],
  ['chime_ray', '它总在黄昏顺着晚风游过邮局屋顶，尾巴尖挂着的小风铃叮叮当当，替迟到的信向等信的人道个歉。谁家窗台挂了风铃，它就会多绕半圈，多响一声。'],
  ['tea_time', '它煮一壶茶要花掉整个下午，壶嘴吐出的蒸汽常常卷成一个个小钟面，指针永远停在谁最想记住的那一刻。邮差写信写累了，就来讨一杯慢慢凉的茶。'],
  ['suitcase_sprite', '它总说箱子已经装满了，转头又塞进一条围巾、两颗糖和谁托带的旧相册。箱盖合上会满足地打个嗝，再把旅行剩下的余温，一路带到邮局柜台前。'],
  ['atlas_moth', '夜里，它沿着旧地图上的虚线慢慢飞，翅膀一扇，山脊和海浪就泛起浅浅的光。迷路的信只要跟着它的翅粉走，总能在天亮前找到该去的门牌。'],
  ['ticket_grub', '它爬过一站，身体就悄悄长出一截新票根，票面上的太阳、山峦和波浪都只有它自己认得。邮局的人说，把它放在信封角落，信就不会在途中走岔。'],
  ['postmark_bird', '它从不挑信，落在谁的信上就盖一枚看不见的邮戳，力道轻得像一滴墨水睡着。据说收到那封信的人，会莫名想起一个很久没见的午后。'],
  ['harbor_lighthouse', '黄昏一到，它就把灯芯拨亮，替晚归的小船和晚归的邮差一同照着码头。灯不常转，只在海风里轻轻点一下头，像在说：回来就好，晚饭还温着。'],
  ['cloud_cable', '上坡时它慢得像在数云朵，满车厢的信封都在轻轻打盹；下坡就忍不住哼歌，把一整条山路的蒲公英都唱得飞起来。邮差说，坐它送信，信会自己变轻。'],
  ['raincoat_sprite', '只在下雨天出门，它把雨声折成小小一块收进口袋，等晴天再拆开，让干燥的信纸也听见一点屋檐下的滴答。帽檐挂着的小水珠，是它留给你查收的签章。'],
  ['stargazer', '白天它在窗边打着轻呼噜，夜里才踮起脚尖，把整片星空收进镜片，替邮局看看哪一封信该寄往哪一颗星。它说，最亮的那颗，是留给还没收到回信的人。'],
  // ── SR 24 ──
  ['snore_pot', '水还没开，它先打起了小呼噜，壶盖跟着一起一伏。邮差进来续水时总要轻手轻脚，怕吵醒一壶正在做美梦的茶。'],
  ['salt', '摇一摇，瓶口会漏出一点海风的咸味，撒在刚写好的信纸上，读信的人就会想起某个晒过太阳的下午。'],
  ['postmark', '它盖戳极认真，每落一下都要轻轻点点头，仿佛在替邮局向这封信作保：收到啦，一切都好。'],
  ['snowball', '捧在手里久了会凉到手心，它却坚持蹲在邮筒边等信，说凉一点，才配得上那些从很远的地方寄来的字。'],
  ['music_box', '上紧发条，它只肯哼一小段曲子，剩下的总留着，说等收信的人走到门口再一起听完。'],
  ['cactus', '刺很软，只是不爱说话。邮差把它摆在窗台，它就安安静静地替所有没寄出的信，守着一小片阳光。'],
  ['candle', '火苗总往有风的那一边歪，像在替夜里写信的人张望。它烧自己烧得很慢，一滴蜡泪都不肯浪费。'],
  ['magnifier', '总爱把小事看得很大：一枚模糊的邮戳、一个写歪的邮字，它都要凑上去研究半天，再心满意足地放大给你看。'],
  ['compass', '它不指北，只朝有茶香和点心的方向微微偏转。邮差迷路时也不急着看地图，跟着它走，多半能摸回邮局门口。'],
  ['pudding', '轻轻一碰就晃三晃，邮差把挂号信交给它看着，它紧张得直哆嗦，等信送到才敢慢慢停下来。'],
  ['wind_chime', '没风的时候也会轻响，像是在小声点名：这封信到了，那封也快了。邮局里的人靠它判断今天的信会不会来。'],
  ['knit_spider', '织的围巾总少一个角，它却理直气壮：留着那个角，好让风钻进去打个招呼。冬天一到，邮筒把手上就多了一圈它织的暖。'],
  ['shell_radio', '只调得到海浪那一台，沙沙地唱一整天。包裹等久了，它就放一阵海声，让纸箱里的人也听见远方。'],
  ['star_jar', '夜里它悄悄数自己的星星，数错一颗也不恼，只把瓶子抱紧一点。谁要是失眠，它就借一颗放在枕边，天亮再收回去。'],
  ['ink', '瓶底藏着一句没写完的话，摇了半天也不肯浮上来。邮差写急了就把它放在窗边晒晒月光，句子自己会慢慢想通。'],
  ['travel_pillow', '沾过哪座城的味道就记得：有海盐的，有面包香的，也有一点点旧火车的铁锈味。它把这些味道压进梦里，替赶夜路的人打个盹。'],
  ['bento_box', '盖子一掀开，香味先替它打招呼。邮差中午在柜台后头蹲着吃，隔壁等信的大爷总会忽然想起：啊，我也该回家热饭了。'],
  ['picnic_cloth', '只要铺开来，哪儿都能变成草地。邮局门口那块晒得到太阳的水泥地，被它一盖，就是全城最舒服的午休地方。'],
  ['ticket_punch', '见到票根就轻轻咬一口，留下一颗小星星。它咬过的东西从不丢，全收在抽屉里，说那是去往各地的门票。'],
  ['umbrella', '撑开时总往旁边偏一点，把雨天让给自己，把晴天让给同行的人。邮差的挂号信包里，永远给它留着最靠边的位置。'],
  ['thermos', '抱在怀里能暖很久，倒出来的总是刚刚好：不烫着嘴，也不凉了心。夜班邮差说，冬天的邮局全靠它续命。'],
  ['map_fold', '折起来是口袋，摊开来是一整片远方。邮差把它压在枕头底下，说这样梦里走路比较不容易迷路。'],
  ['snow_globe', '摇一摇，就能把一座城重新下起雪来。它最拿手的，是把窗外的大太阳变回某个冬天的傍晚，再送给想念冷的人。'],
  ['walking_stick', '走三步就要歇一歇，却总说自己在探路。邮局后院那条走了八百遍的小道，被它探得比谁都熟。'],
  // ── R 24 ──
  ['stamp', '角上总舍不得贴平，翘起一小片，像在朝收信的人招手。'],
  ['paper_boat', '只在杯垫那么大的水里航行，也郑重地鸣了一声汽笛。'],
  ['keyring', '一晃就叮叮响，替钥匙保管着所有没说出口的去处。'],
  ['badge', '别在袖口偷偷反光，像一枚不肯大声说话的勇气。'],
  ['shell', '贴近了能听见一点潮声，把很远的海放到你耳边。'],
  ['button', '从旧外套上掉下来，也舍不得换新，就在抽屉里等着被缝回去。'],
  ['feather', '轻得像一句没说完的话，落在信纸边上，替谁把后半句补上。'],
  ['pebble', '被水磨得圆滚滚，口袋里揣着它，走路都会稳一点。'],
  ['candy_wrap', '揉一揉就沙沙响，把吃完的甜偷偷留了一张底稿。'],
  ['dried_flower', '颜色淡了，可那天的好天气还夹在花瓣里，一打开就香。'],
  ['ticket', '边角被摸得有点卷，终点站的名字藏着掖着，只给检票的小夹看。'],
  ['map_scrap', '缺的那一块最让人惦记，剩下的地方，刚好够画到下一个转角。'],
  ['bell', '摇一摇就像在应声，仿佛邮局里总有人替你答一句「在呢」。'],
  ['cap', '翻过来像一枚小盾牌，其实只挡过一点汽水和一阵风。'],
  ['clothespin', '总想夹住一点什么：一张便条、半句话，还有窗口吹进来的风。'],
  ['sticker', '粘上了就舍不得撕，只好带着它一起去哪儿都亮一点。'],
  ['luggage_tag', '背面写着只有风能看懂的名字，所以它总爱跟着风一起走。'],
  ['striped_sock', '总少一只，另一只正在洗衣机里转着圈旅行，回来还带着泡泡。'],
  ['sleep_mask', '一戴上，大白天也能梦见夜里的星星，梦里还带着洗衣粉的香味。'],
  ['film_roll', '每按一下快门，就偷偷收走一寸光；洗出来时，全家都说那天的太阳偏心。'],
  ['train_whistle', '轻轻一吹，整条街都以为有火车进站；其实只是邮差要过马路。'],
  ['enamel_mug', '杯沿磕掉的那一点瓷，是上次露营的纪念；喝热水时，它会轻轻漏一点风。'],
  ['bus_token', '被摸得发亮，却怎么也舍不得花掉——它记得每一趟回家的车。'],
  ['bandaid', '走累了就贴上它，连路都变得温柔；撕下来时，还粘着一小片勇敢。'],
];

/** 16 只 SSR 的「邮差便笺」（首句短、像邮差随手写在包裹背面的字）。 */
const POSTMAN_NOTES = {
  cloud: '今日小雨三分钟，恰好够把一封信读软。',
  moon_cat: '它守夜，我守它；回信的事，就拜托月色了。',
  crane: '飞得慢不是偷懒，是替你把沿途的风景折进信里。',
  sun_lamp: '夜班费是一碗蜂蜜水，它说记在账上，明年再还。',
  dew: '清晨第一颗露水，麻烦留给下一个拆信的人。',
  star_snail: '等它送到，星星应该刚好排好队。',
  chime_ray: '听见风铃响，就知道有封信正往你这边绕路。',
  tea_time: '茶凉之前，最好把那封想写的信写完。',
  suitcase_sprite: '它又偷偷多塞了一件东西，这回是一小包糖。',
  atlas_moth: '跟着虚线飞，别让一封好信走岔了路。',
  ticket_grub: '票根越长，说明它越舍不得离开这一站。',
  postmark_bird: '这枚戳看不见，可谁收到都会想一想你。',
  harbor_lighthouse: '码头灯还亮着，晚一点回来也没关系。',
  cloud_cable: '上坡慢慢来，下坡记得替我们哼首歌。',
  raincoat_sprite: '雨天路滑，它把雨声折好放进了你的那封信。',
  stargazer: '今晚的星图已核对完毕，最亮的那颗留给你。',
};

/** id → { id, story, note }（冻结；按 id 稳定映射，坏 id 给空故事的安全默认）。 */
export const CHARM_LORE = Object.freeze(Object.fromEntries(LORE_ROWS.map(([id, story]) => [
  id,
  Object.freeze({ id, story, note: POSTMAN_NOTES[id] || '' }),
])));

/** 64 个 lore id（与 SL_CHARMS 同集合、同顺序）。 */
export const CHARM_LORE_IDS = Object.freeze(Object.keys(CHARM_LORE));

/** 安全读取：只认自有键；未知 / 坏 id 返回 { id:'', story:'', note:'' }，不抛错。 */
export function charmLoreOf(id) {
  const key = typeof id === 'string' ? id.trim() : '';
  if (key && Object.prototype.hasOwnProperty.call(CHARM_LORE, key)) {
    const row = CHARM_LORE[key];
    return { id: key, story: row.story, note: row.note };
  }
  return { id: '', story: '', note: '' };
}

/* ── 本周小报：纯函数，按 7 天桶轮换；不读时钟 / 随机 / IO ───────────────────────── */

/** 小报导语（每期换一条；都落在「邮局 / 慢日子 / 新到」上）。 */
const WEEKLY_LEADS = [
  { headline: '夜班邮差把新到的包裹，轻轻放在你门口', deck: '据夜班邮差说，本周的邮袋比往常沉了一点——不是信多，是有几位新朋友赖着不肯出来。掀开看看，它们已经把邮票角舔好了。' },
  { headline: '本周新到三位，都沾着一点路上的灰', deck: '新到的三位不肯排队，非要挤在头版。邮差只好把邮戳擦亮，先给它们各盖一下：到了，都到了，先喝口热水。' },
  { headline: '邮局这周没什么大事，只有三件小事', deck: '本周邮局照常慢吞吞：茶在炉上温着，信在桌上晾着，新朋友在包裹里探头探脑。你来得正好，把这一页读完再走。' },
  { headline: '门口的风铃响了三回，带回三张新面孔', deck: '风把邮局门口的铃铛吹响了三回，每一回都带进来一位新面孔。邮差翻开小本子：嗯，这周的页数又不够写了。' },
  { headline: '邮路上下了一点小雨，来件都带着潮气', deck: '本周的邮路上下了一点小雨，新到的小家伙们把雨声折进口袋，一路叮叮当当地送到了柜台。报纸也有点潮，正好慢慢读。' },
  { headline: '这一周，邮差把慢日子折成了小小一叠', deck: '邮局这周照旧没什么大事：有人寄信，有人等信，有三位刚到的朋友把邮票角舔得湿漉漉的。日子很慢，正好把这一页读完。' },
  { headline: '头版没有大新闻，只有三件刚拆包的小东西', deck: '本周头版没有大新闻，只有三件刚拆包的小东西，和一位被灯照着的小生灵。邮差说：把小事写大字，才不算辜负慢日子。' },
  { headline: '包裹在柜台后排了一小列，最上面三位等不及了', deck: '包裹在柜台后排了一小列，最上面那三位已经迫不及待。别急，先让邮差把火漆按好——这一期，我们慢慢看。' },
];

/** 尾花（每期换一句；像报纸角落里的小字）。 */
const WEEKLY_PS = [
  '下期预告：邮袋里还剩半块饼干，和一段没讲完的路。',
  '本刊由慢递邮局夜班柜台手抄，错字一律算在台灯头上。',
  '提醒：读完请把报纸折成纸船，放进杯垫那么大的水里。',
  '夜班邮差留言：信慢慢写，字慢慢认，日子慢慢过。',
  '本期邮戳盖得有点歪，邮差说这样更像手写的。',
  '如遇小雨，请把这一页举过头顶，它比伞轻一点。',
  '据说把报纸翻到背面，能闻到一点刚烤好的面包香。',
  '下期不一定准时，但一定会来——这是邮局的老规矩。',
];

/** 7 天桶（与 featuredCharmId 同一个 epoch 切法；坏 now 当 0）。 */
export function weekBucketOf(now) {
  const n = Number(now);
  const ms = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return Math.floor(ms / CAPSULE_RULES.featuredPeriodMs);
}

function mod(n, len) {
  const m = Math.floor(Number(n) || 0);
  const l = Math.max(1, Math.floor(Number(len) || 1));
  return ((m % l) + l) % l;
}

function loreCard(id) {
  const key = typeof id === 'string' ? id.trim() : '';
  const c = key && Object.prototype.hasOwnProperty.call(CHARM_BY_ID, key) ? CHARM_BY_ID[key] : null;
  const l = charmLoreOf(key);
  return {
    id: c ? c.id : '',
    name: c ? c.name : '',
    rarity: c ? c.rarity : 'R',
    quip: c ? c.quip : '',
    image: c ? c.image : '',
    lore: l.story,
    note: l.note,
  };
}

/**
 * 本周小报（纯函数；同一个 now 永远同一份）：
 *   { issueNo, headline, deck, ps, sign,
 *     featured: { id, name, rarity, quip, image, lore, note },   // 本期 UP
 *     arrivals: [card, card, card] }                             // 本周新到（非 UP 的 SSR + SR + R）
 * 返回全新对象；不引用 CHARM_BY_ID / CHARM_LORE 里的内部对象。
 */
export function weeklyCharmIssue(now) {
  const bucket = weekBucketOf(now);
  const featuredId = featuredCharmId(now);
  const ssrIdx = SSR_CHARM_IDS.indexOf(featuredId) >= 0 ? SSR_CHARM_IDS.indexOf(featuredId) : 0;
  // 3 位新到：一位非当期 SSR（+5 错开）+ 一位 SR + 一位 R；三池互不相交，必不重复。
  const arrivalSsr = SSR_CHARM_IDS[mod(ssrIdx + 5, SSR_CHARM_IDS.length)];
  const arrivalSr = SR_CHARM_IDS[mod(ssrIdx * 3 + 2, SR_CHARM_IDS.length)];
  const arrivalR = R_CHARM_IDS[mod(ssrIdx * 5 + 7, R_CHARM_IDS.length)];
  const lead = WEEKLY_LEADS[mod(bucket, WEEKLY_LEADS.length)];
  return {
    issueNo: mod(bucket, 99) + 1,
    headline: lead.headline,
    deck: lead.deck,
    ps: WEEKLY_PS[mod(bucket * 3 + 1, WEEKLY_PS.length)],
    sign: WEEKLY_SIGN,
    featured: loreCard(featuredId),
    arrivals: [loreCard(arrivalSsr), loreCard(arrivalSr), loreCard(arrivalR)],
  };
}
