#!/usr/bin/env node
/**
 * design/scene/gen-second-life.mjs —— 生成 Travel V3 / V3.1 / V3.2 的 38 张素材
 *
 * 产物（assets/travel/v3/）：
 *   friend-<id>.jpg  ×16  朋友半身像（512×512）
 *   object-<id>.jpg  ×16  奶油纸面上的单件小物（512×512）
 *   scene-{home,away,return}.jpg ×3  无角色场景（960×600）
 *   scene-post.jpg   ×1   V3.1「旅行邮局」无角色场景（960×600）
 *   envelope-sealed.jpg ×1  V3.2「旅行邮局 2.0」封信主视觉（960×600，中央火漆）
 *   card-back.jpg    ×1   V3.2「旅行邮局 2.0」卡背（512×512）
 * 共 38 张：前 35 张的 id 与 docs/TRAVEL-V3-SPEC.md §6 的固定集合一一对应；
 * scene-post.jpg 为 docs/TRAVEL-V3.1-SPEC.md §4.6 邮局页新增；
 * envelope-sealed.jpg / card-back.jpg 为 docs/TRAVEL-V3.2-SPEC.md §5 新增（仅新增，不改旧 36 张）。
 *
 * 画风：延续 assets/travel/yard.jpg / room.jpg / train.jpg —— 暖奶油、浅绿、赭石，
 * 深棕色细描边 + 2D 平涂绘本感；禁止猪 / 鲨鱼帽 / 文字 / 水印 / 边框。
 *
 * 流程：
 *   1) Seedream（doubao-seedream-5-0-pro-260628）按提示词出原图，落到 assets/travel/v3/.raw/
 *      （最小出图面积 921600px：方图用 1024×1024，场景用 1280×800）
 *   2) 本地起只读小服务 + headless Chrome 的 canvas 做高质量缩放与 JPEG 重编码：
 *      方图 → 512×512，场景 → 960×600；写回 assets/travel/v3/<name>.jpg
 *   3) 成功后清掉 .raw/；失败的保留 .raw/<name>，重跑会自动续压，不重复烧 API。
 *
 * 用法：
 *   node design/scene/gen-second-life.mjs --list
 *   node design/scene/gen-second-life.mjs --only friend-grandma,object-ticket,scene-home   # 先出小样
 *   node design/scene/gen-second-life.mjs                                                # 补齐全部（已有跳过）
 *   node design/scene/gen-second-life.mjs --force                                        # 全部重生成
 *   node design/scene/gen-second-life.mjs --only friends                                 # 只补 16 个朋友
 *   node design/scene/gen-second-life.mjs --only mail                                    # 只补 V3.2 邮局 2 张（envelope-sealed, card-back）
 *   node design/scene/gen-second-life.mjs --check                                        # 只验收数量/尺寸/体积
 *   node design/scene/gen-second-life.mjs --shrink-only [--only ...]                     # 只压 .raw 里已有的原图（覆盖成品）
 *   可选：--concurrency N（1..4，默认 4）、--no-shrink（保留 .raw 原图）、--keep-raw、
 *         --ref <图片>（给 Seedream 传画风参考图，默认不传）
 *
 * Key：优先环境变量 ARK_IMAGE_KEY，其次 D:/pet/.ark-image-key（再退到仓库上级目录与 ~/.ark-image-key）。
 *      脚本不会打印、写入或提交 key；错误信息里的 key 会被打码。
 * 约束：只写 design/scene/gen-second-life.mjs 与 assets/travel/v3/；不碰 git、docs、core、client。
 */
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, readdir, stat, rm, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/v3');
const rawDir = join(outDir, '.raw');

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';

// 目标尺寸与质量：Seedream 最小出图面积 921600px，所以先出大图再压。
const TARGET = {
  friend: { gen: '1024x1024', w: 512, h: 512, q: 0.84 },
  object: { gen: '1024x1024', w: 512, h: 512, q: 0.84 },
  scene: { gen: '1280x800', w: 960, h: 600, q: 0.82 },
  // 卡背：方图 512×512；目标 25–80KB，质量略低一点（q=0.80）避免纹样密集时超体积。
  card: { gen: '1024x1024', w: 512, h: 512, q: 0.80 },
};

const MAX_ATTEMPTS = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────────── CLI ─────────────────────────────
const argv = process.argv.slice(2);
const hasFlag = (n) => argv.includes('--' + n);
const optOf = (n, def) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const optValue = (n) => {
  const i = argv.indexOf('--' + n);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error(`--${n} 需要一个值`);
  return v;
};

const USAGE = `用法：
  node design/scene/gen-second-life.mjs [--only <names|friends|objects|scenes|mail>] [--force]
        [--concurrency 4] [--no-shrink] [--keep-raw] [--ref <image>]
  node design/scene/gen-second-life.mjs --list
  node design/scene/gen-second-life.mjs --check
  node design/scene/gen-second-life.mjs --shrink-only`;

// ───────────────────────────── 提示词 ─────────────────────────────
// 共用禁令：项目 IP 是鲨猪，但 V3 素材里绝不能出现猪/鲨鱼帽；票据/招牌/书脊等也不许带字。
const NO = '整幅插画自然铺满画面，背景一直延伸到图片四边和四角，不要留白边或画框；画面中不要出现猪、鲨鱼、鲨鱼帽，不要出现任何文字、字母、数字、招牌、水印、边框或签名。';

const STYLE_FRIEND = [
  '2D 平涂绘本风角色插画，方形构图，手绘矢量质感，轻微纸面颗粒。',
  '统一的深棕色细描边，线条干净利落；扁平色块，只在必要处用极轻的渐变和柔和阴影。',
  '配色与系列一致：暖奶油色、浅绿、赭石、砖红与柔和橘黄，温暖柔和的自然光，低饱和但干净。',
  '角色居中、面向观者、半身像或坐姿，神情自然亲切，占画面主要部分；背景简洁并略微虚化，与角色色调协调。',
  NO,
].join('');

const STYLE_OBJECT = [
  '2D 平涂绘本风静物小插画，方形构图，手绘矢量质感，轻微纸面颗粒。',
  '统一的深棕色细描边，线条干净利落；扁平色块，只在必要处用极轻的渐变和柔和阴影。',
  '配色：暖奶油色、浅绿、赭石、砖红与柔和橘黄，柔和暖光，低饱和但干净。',
  '画面中央只放一件小物，俯视或四分之三视角，物件完整、不裁切，占画面约一半到三分之二，四周留出呼吸空间；',
  '物件放在暖奶油色纸面上，纸面带极轻的纤维颗粒，投下柔和的接触阴影。',
  NO,
].join('');

const STYLE_SCENE = [
  '2D 平涂绘本风场景插画，横向 16:10 构图，手绘矢量质感，轻微纸面颗粒。',
  '统一的深棕色细描边，线条干净利落；扁平色块，只在必要处用极轻的渐变和柔和阴影。',
  '配色与系列一致：暖奶油色、浅绿、赭石、砖红与柔和橘黄，温暖安静的晨光或暖灯光，低饱和但干净。',
  '画面中没有任何角色，只有安静的场景与物件；主体完整，四周留一点呼吸空间，不要画框。',
  NO,
].join('');

// V3.2 卡背：满幅图案、中心对称、缩小后仍可辨认；不用矩形外框（"卡背"本身由 UI 圆角裁切）。
const STYLE_CARD = [
  '2D 平涂绘本风卡牌背面插画，正方形构图，满幅图案，手绘矢量质感，轻微纸面颗粒。',
  '统一的深棕色细描边，线条干净利落；扁平色块，只在必要处用极轻的渐变和柔和阴影。',
  '配色与系列一致：暖奶油色纸面、浅绿、赭石、砖红与柔和橘黄，温暖柔和的自然光，低饱和但干净。',
  '图案简洁、块面清晰、近似中心对称，缩小后仍能看清中央圆印；纹样自然铺满画面并延伸到四边，不要矩形外框、不要相框、不要留白边。',
  '画面中不要出现任何角色、人物或动物（没有猪、猫、狗、鸽子等）。',
  NO,
].join('');

// 16 位朋友：id 与角色对照严格按任务书 / TRAVEL-V3-SPEC §6。
const FRIENDS = [
  {
    id: 'grandma',
    desc: '外婆：一位慈祥的中国老奶奶，约七十岁，银白色头发在脑后挽成低发髻，眼角有温暖的笑纹，穿浅绿色针织开衫与奶油色立领衬衣，臂弯挎着一只小竹篮，站在茶馆门口；身后是暖棕色木格门、半卷的竹帘、一盏柔和的纸灯笼和几盆绿植。傍晚前的暖光，画面温暖安静。',
  },
  {
    id: 'tea_owner',
    desc: '茶屋老板：一位四十岁上下的温和男性，短发微卷，穿奶油色卷袖衬衣与靛青色亚麻围裙，双手捧着一把小陶茶壶，站在茶屋木柜台后；背景是摆着陶罐与素面茶叶罐的木架、一缕白色茶汽和暖黄灯光。',
  },
  {
    id: 'tram_cat',
    desc: '电车猫：一只圆润可爱的橘色虎斑猫，奶油色肚皮，绿色眼睛，系着浅绿色小围巾，端坐在老式电车的木质长椅上，前爪并拢，尾巴轻轻卷在身侧；背景是暖棕色木质车厢、黄铜扶手与车窗外柔和的浅绿街景和暖光。它是一只猫。',
  },
  {
    id: 'ferry_clerk',
    desc: '渡轮售票员：一位二十多岁的年轻女性，齐肩深棕短发，戴一顶浅绿色小圆帽，穿奶油色衬衣与藏青色马甲，手里拿着一沓米色票纸和一枚小铜铃，站在木制售票窗口后；背景是售票亭的木框、浅绿窗框，以及窗外柔和的浅蓝绿色海面与码头。票纸上没有文字。',
  },
  {
    id: 'dock_fisher',
    desc: '码头渔夫：一位五十多岁的渔夫，皮肤被海风吹成暖棕色，灰白短胡须，戴赭黄色针织帽，穿芥末黄雨衣与浅绿毛衣，肩上搭着一圈粗麻绳，站在木码头上；身后有系着缆绳的小木船、几只海鸥与暖奶油色天空。笑容朴实友好。',
  },
  {
    id: 'spice_seller',
    desc: '全幅满构图的集市近景：一位笑容爽朗的中年女性香料摊主，深色头发挽起，系着赭红色与浅绿条纹的披肩，穿奶油色长袖上衣，手里拿着一只小木勺，站在香料摊后；镜头贴近摊位，摊上摆满一只只素面小陶碗与牛皮纸袋，盛着赭黄、砖红、浅绿、暖棕的香料粉末；摊位与后方的暖色棚布、悬挂布幔一直铺到画面四边，背景里不要出现其他人物，纸袋和陶碗上都没有文字。这是一张满幅插画，背景延伸到图片边缘和四角，不是卡片，没有外框、没有留白边、没有圆角矩形。',
    // 模型对这张反复套「奶油色圆角卡片边框」；压图时先裁掉约 8% 的边再缩放（原图 1024 → 裁 84px/边）。
    crop: 0.082,
  },
  {
    id: 'market_auntie',
    desc: '市场阿姨：一位热情的中年女性，短卷发别在耳后，穿浅绿色围裙与赭红色格子衬衣，臂弯挎着一只藤篮，篮里装着浅绿的小青菜和橘色的果实，站在菜市场摊位旁；四周是木箱与竹筐里码得整整齐齐的浅绿蔬菜、橘黄南瓜与砖红番茄，背景是暖色遮阳棚和晨光。',
  },
  {
    id: 'bookstore_owner',
    desc: '书店老板：一位温和的中年男性，圆框眼镜，微微花白的短发，穿赭棕色开衫与奶油色衬衣，怀里抱着一本摊开的书，站在旧书店的书架之间；身后是高大的木书架、暖黄色台灯与一盆小绿植。书脊上没有文字。',
  },
  {
    id: 'lima_fisher',
    desc: '利马渔夫：一位四十岁左右的南美渔夫，暖棕色皮肤，短黑发，戴一顶带几何纹样的彩色针织帽，穿赭黄色毛衣与浅绿围巾，坐在小木船上修补一张浅绿色渔网；身后是柔和的浅蓝绿色海面、几只海鸥与奶油色天空。笑容爽朗。',
  },
  {
    id: 'beach_vendor',
    desc: '海滩小贩：一位二十多岁的年轻人，戴宽檐草帽，穿奶油色短袖衬衣与浅绿色围裙，臂弯托着一只浅木托盘，上面摆着几杯插着吸管的橘色果汁和几片切好的芒果，站在海滩边；身后是浅绿色条纹遮阳伞、奶油色沙滩与柔和的浅蓝绿海面。饮料杯上没有文字或商标。',
  },
  {
    id: 'barista',
    desc: '咖啡师：一位三十岁左右的女性，深色头发扎成低马尾，穿奶油色衬衣与赭红色围裙，双手端着一杯带心形拉花的拿铁，站在咖啡吧台后；背景是黄铜意式咖啡机、木架上的素面陶杯与一盆小绿植，暖黄灯光。杯子和机器上都没有文字或商标。',
  },
  {
    id: 'ferry_captain',
    desc: '全幅满构图的驾驶舱近景：一位六十岁上下的渡轮船长，花白络腮胡，戴深藏青色船长帽（帽徽只是一个简单的金色小锚图案），穿藏青色双排扣外套与奶油色高领毛衣，双手扶着一只木质舵轮；镜头在驾驶舱内贴近船长，木质窗框、窗外的浅蓝绿色海面与奶油色天空一直铺到画面四边，神情沉稳和蔼。这是一张满幅插画，背景延伸到图片边缘和四角，不是卡片，没有外框、没有留白边、没有圆角矩形。',
  },
  {
    id: 'station_cat',
    desc: '站台猫：一只灰白相间的短毛猫，胸前和爪子是奶油白色，琥珀色眼睛，系着赭红色小领巾，端坐在老式火车站的木质长椅上，尾巴绕在身侧；旁边放着一只旧皮箱，背景是暖色站台、木质雨棚、暖黄站灯与远处浅绿的树影。它是一只猫。',
  },
  {
    id: 'pigeon',
    desc: '灰鸽：一只圆润可爱的灰鸽子，灰蓝色羽毛，脖颈带一点青绿色虹彩，橘色小脚，站在浅奶油色石台上，嘴里衔着一小枝浅绿橄榄叶；背景是虚化的暖奶油色天空、浅绿树冠与赭石色屋顶。它是一只鸽子。',
  },
  {
    id: 'little_dog',
    desc: '站台小狗：一只奶油色与浅赭色相间的小型犬，像小梗犬或串串狗，垂耳，黑亮圆眼睛，湿润的小黑鼻子，系着红色项圈，坐在站台的木地板上，尾巴轻轻摇动；旁边是一只旧皮箱，背景是暖色站台、木质雨棚、暖黄站灯与远处浅绿树影。它是一只小狗。',
  },
  {
    id: 'old_traveler',
    desc: '背包旅人：一位六十多岁的旅人，戴一顶磨旧的宽檐草帽，花白胡须，穿浅绿色工装外套与赭色围巾，背着一只鼓鼓的赭棕色帆布背包（包上只有几块素色补丁，没有文字），手里拿着一本素面小笔记本和一支铅笔，站在车站月台边；背景是暖色站台、木长椅与浅绿远山，笑容从容。',
  },
];

// 16 件物件：全部放在奶油纸面上、单件、柔和阴影、绘本感；票面/纸面一律无文字。
const OBJECTS = [
  {
    id: 'ticket',
    desc: '一张旧式的奶油色硬纸车票，长方形，边角微圆，一侧带齿孔撕边，票面微微泛黄、边角有点磨旧；票面只有一条浅绿色横色带、一枚赭红色小圆章（圆章内只有一个简单的小船剪影）和两条极简的装饰短线，没有任何文字或数字；车票轻轻斜放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'key',
    desc: '一把黄铜色小钥匙，钥匙柄是圆润的三叶草形状，钥匙齿简单清晰，钥匙环上系着一小截赭红色棉线与一枚素面小木牌（木牌上没有文字）；钥匙平放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'pressed_leaf',
    desc: '一片压平的银杏叶，浅绿色渐渐过渡到叶缘的赭黄色，叶脉清晰，夹在两张半透明的白色薄纸之间，纸页的一角用一小截细麻绳系住；整体平放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'shell',
    desc: '一枚完整的扇贝贝壳，奶油白色底，壳面有赭石色与浅橘色的放射状条纹和细密的扇形纹路，边缘圆润干净；斜放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'button',
    desc: '一枚赭红色四孔圆纽扣，表面有温润的釉光和一圈浅浅的奶油色缝线，旁边散着一小截穿过扣眼的浅绿色棉线；放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'ribbon',
    desc: '一截赭红色丝带，系成一个松散的小蝴蝶结，丝带边缘略带磨旧感，两条尾端自然垂落；平放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'postcard',
    desc: '一张横向的旧明信片，奶油色厚纸，画面一面向上，画着一幅暖色小风景：浅绿山丘、奶油色天空、赭石色小屋和一条弯弯的小路，画面干净；明信片的一角微微翘起，露出一小条空白背面（没有文字和数字）；斜放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'bus_ticket',
    desc: '一张浅绿色的旧巴士票，长条形，两端有撕口和齿孔，票面只有赭石色与奶油色的简单横条、一个小圆点和一枚无字的小圆章；票的一角微微卷起，斜放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'receipt',
    desc: '一张窄长的旧收据小票，奶油白色薄纸，纸面只有几行由浅棕色小点和短横线组成的示意性记号（不是文字、不是数字），下端微微卷起；小票平放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'paper_bag',
    desc: '一个牛皮纸小纸袋，袋口向下折了两折，用一截浅绿色细麻绳系着一个小蝴蝶结，袋身只有一枚素色小圆章（没有文字）；纸袋立在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'chipped_cup',
    desc: '一只奶油色陶瓷小杯，圆润杯身，杯口有一个小小的缺口，杯身画着一条赭红色手绘波浪纹，杯把圆润，杯里空着；从侧前方看，放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'toy_cat',
    desc: '一只手工布艺小猫玩偶，浅橘色与奶油色相间，圆圆的耳朵，黑色小纽扣眼睛，缝线胡须，脖子上系着一条赭红色小围巾，坐姿；放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'feather',
    desc: '一根灰蓝色的小羽毛，羽尖渐变成一点赭石色，羽枝柔软清晰，羽轴自然弯曲；斜放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'coin',
    desc: '一枚旧黄铜硬币，边缘有细密齿纹，币面中央只有一个小小的帆船剪影图案（没有文字、没有数字），硬币旁系着一小截赭红色细绳；平放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'map_scrap',
    desc: '一小块撕下来的旧地图纸，边缘不规则、微微卷起，纸面上有浅绿与赭石的柔和色块、一条虚线路径、几个小圆点和一个赭红色小叉号（没有文字、没有字母）；斜放在奶油纸面上，投下柔和阴影。',
  },
  {
    id: 'lunchbox',
    desc: '一个圆角长方形的浅绿色铁皮便当盒，盒盖上有奶油色细条纹和一只小巧的黄铜搭扣，侧面有一只小提手，盒盖闭合，盖子边缘露出一小角奶油色格子餐布；从四分之三视角看，放在奶油纸面上，投下柔和阴影。',
  },
];

// 4 张场景：无角色、无文字（scene-post 为 V3.1 旅行邮局页，2026-12-14 新增）。
const SCENES = [
  {
    id: 'home',
    desc: '清晨的家门口：从屋内看向一扇半开的暖棕色木门，门边有一小片晨光斜斜照进来；门口的木地板上放着一只藤编篮子，篮子里叠着一块浅绿色格子布，篮子旁摆着一双小鞋和一盆绿植；墙边有木质衣帽钩和一顶草帽，门外透出浅绿的庭院与暖奶油色晨光。画面温暖、安静、有生活气息。',
  },
  {
    id: 'away',
    desc: '空荡荡的家：暖奶油色墙面的小房间，一扇木窗半开着，浅绿色窗帘被风轻轻吹起；窗边的小木桌上留着一只奶油色陶瓷杯，杯口还冒着极淡的热气；桌旁有一把空椅子，窗台上有一小盆绿植和一本合上的书；窗外是浅绿的树影与奶油色天空，斜斜的午后暖光落在木地板上。安静、空落但不冷清。',
  },
  {
    id: 'return',
    desc: '归来的桌面：傍晚的暖光里，一张木桌上放着一只牛皮纸包裹，用赭红色细麻绳系着蝴蝶结；包裹旁压着一张空白明信片（正面画着简单的小风景，没有文字）和一枚小贝壳；桌角有一盏亮着暖黄光的台灯，旁边是一杯冒着热气的茶和一小盆绿植；背景是柔和的暖奶油色墙面与浅绿窗影。温暖、安心，像有人刚刚回来。',
  },
  {
    // V3.1 旅行邮局（TRAVEL-V3.1-SPEC §4.6）：背景图要能垫标题、本期远方卡与抽卡按钮，
    // 所以道具全部靠左右两侧与下方，上方墙面和正中央桌面留空。
    id: 'post',
    desc: '傍晚的旅行邮局角落：画面上方约四成是温暖安静的暖奶油色墙面，只有柔和光晕、极淡的纸面颗粒和一点斜斜的暖光，不挂画、不挂招牌，留给界面叠放内容；下方是一张暖棕色木桌，木纹柔和。桌面左侧靠边放着一只小巧的赭红色圆顶小邮筒，黄铜投信口，侧面有一面小旗，筒身素面没有文字；邮筒旁叠着几封奶油色空白信封和几张空白明信片，信封角上贴着无字的小邮票（只有简单的叶子、帆船或星星小图案），旁边还有一小卷麻绳和一枚封好的赭红色封蜡。桌面右侧靠边是一盏亮着暖黄光的黄铜台灯、一小盆绿植和一只冒着淡淡热气的奶油色茶杯，旁边放着一枚黄铜封蜡章和几枚空白邮票。画面正中央的桌面留空，只有木纹和柔和光斑；主要物件集中在左右两侧与下方，不要挡住中央。信封、明信片、邮票、纸片全部空白，不要出现任何文字、字母、数字、地址或印章文字；不要出现任何人物、猫、狗、鸽子或其他动物。',
  },
];

// V3.2 旅行邮局 2.0（docs/TRAVEL-V3.2-SPEC.md §5）：封信主视觉 + 卡背。
// 文件名是完整裸名（不带 scene-/friend-/object- 前缀，由 UI 直接拼 /life/art/<name>.jpg），
// 所以单独成组（--only mail / 精确文件名），不破坏旧 36 张的命名与选择逻辑。
const MAIL_ART = [
  {
    name: 'envelope-sealed',
    kind: 'scene',
    label: '封信主视觉',
    // 信封大面积平涂、细节少；q=0.82 只有 ~58KB，低于 70–140KB 目标，单张提到 0.90。
    q: 0.9,
    desc: '一只封好的奶油色信封平放在暖奶油色纸面上，整体居中，信封约占画面宽度的一半、高度的六成；信封是厚实的奶油色纸，正面朝上，封口折成三角形，封口尖端压着一枚圆润的砖红色火漆印——火漆印正好位于整幅画面的正中央，作为点击焦点，火漆边缘微微不规则，印面只压着一枚简单的小叶子浮雕，没有任何文字；信封右上角贴着一枚无字的齿孔小邮票（奶油色底，只有一片浅绿叶子或一只小帆船图案，没有字母、数字和面值）；邮票旁叠着半个空白的邮戳圆环（圆环里只有波浪线和小圆点，没有日期、字母或数字），邮戳线是柔和的赭石色；信封左下角压着一小段赭红色麻绳，绳头松松地卷着；信封和火漆下方有柔和的投影。周围是大面积干净的暖奶油色纸面，带极淡的纸张纤维与暖光；画面左上角和右下角各点缀一小枝浅绿叶子，画面上方和下方各留出一段干净纸面，供界面放置文案与按钮；整幅铺满、满出血。画面中不要出现任何人物、猫、狗、鸽子或其他动物；信封、邮票、邮戳、纸面上都没有文字、字母、数字或地址。',
  },
  {
    name: 'card-back',
    kind: 'card',
    label: '卡背',
    desc: '手绘卡背：满幅图案、近似中心对称。暖奶油色纸面底，纸面带极淡的纤维与轻微做旧；正中央是一枚圆形的砖红色火漆印（直径约占画面三分之一），火漆边缘圆润略不规则，印面压着一枚奶油色的小信封与一片叶子的浮雕图案，没有任何文字；火漆外沿围着一圈赭石色小圆点与浅绿色短波浪线。四角与四边对称分布：左上与右下各一枚空白的邮戳圆环（圆环内只有波浪线、小星星与小圆点，没有日期、字母或数字，圆环旁带几道邮戳波浪线），右上与左下各一枚无字的齿孔小邮票（一枚印着浅绿叶子，一枚印着赭红色的小帆船或海浪，都没有字母、数字和面值）；四角各有一小枝浅绿叶子与赭红色小圆点，纹样自然延伸到画面四边。整体色调暖奶油、浅绿、赭石、砖红，少量柔和橘黄。画面铺满、不要矩形外框、不要相框、不要留白边；不要出现任何人物、猫、狗、鸽子或其他动物；邮票、邮戳、火漆与纸面上都没有任何文字、字母、数字或日期。',
  },
];

const MANIFEST = [
  ...FRIENDS.map((f) => ({
    name: `friend-${f.id}`,
    kind: 'friend',
    id: f.id,
    crop: f.crop || 0,
    prompt: STYLE_FRIEND + '\n\n角色：' + f.desc,
  })),
  ...OBJECTS.map((o) => ({
    name: `object-${o.id}`,
    kind: 'object',
    id: o.id,
    prompt: STYLE_OBJECT + '\n\n物件：' + o.desc,
  })),
  ...SCENES.map((s) => ({
    name: `scene-${s.id}`,
    kind: 'scene',
    id: s.id,
    prompt: STYLE_SCENE + '\n\n场景：' + s.desc,
  })),
  ...MAIL_ART.map((m) => ({
    name: m.name,
    kind: m.kind,
    id: m.name,
    crop: m.crop || 0,
    q: m.q || 0,
    prompt: (m.kind === 'card' ? STYLE_CARD : STYLE_SCENE) + '\n\n' + m.label + '：' + m.desc,
  })),
];
const BY_NAME = new Map(MANIFEST.map((e) => [e.name, e]));

function selectEntries(onlyArg) {
  if (!onlyArg) return MANIFEST.slice();
  const tokens = onlyArg.split(',').map((s) => s.trim()).filter(Boolean);
  if (!tokens.length) throw new Error('--only 为空');
  const picked = new Set();
  for (const t of tokens) {
    if (t === 'all') { MANIFEST.forEach((e) => picked.add(e.name)); continue; }
    if (t === 'friends') { FRIENDS.forEach((f) => picked.add('friend-' + f.id)); continue; }
    if (t === 'objects') { OBJECTS.forEach((o) => picked.add('object-' + o.id)); continue; }
    if (t === 'scenes') { SCENES.forEach((s) => picked.add('scene-' + s.id)); continue; }
    if (t === 'mail' || t === 'v32') { MAIL_ART.forEach((m) => picked.add(m.name)); continue; }
    if (BY_NAME.has(t)) { picked.add(t); continue; }
    throw new Error(`未知的 --only 项：${t}（可用：friends / objects / scenes / mail / 具体文件名如 friend-grandma、envelope-sealed）`);
  }
  return MANIFEST.filter((e) => picked.has(e.name));
}

// ───────────────────────────── 小工具 ─────────────────────────────
function jpegSize(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) break;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function imageMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

async function fileInfo(p) {
  try {
    const buf = await readFile(p);
    return { bytes: buf.length, dim: jpegSize(buf), magic: imageMagic(buf) };
  } catch (_) {
    return null;
  }
}

function fmtKB(n) {
  return Math.round(n / 1024) + 'KB';
}
function fmtMB(n) {
  return (n / 1048576).toFixed(2) + 'MB';
}

async function readKey() {
  if (process.env.ARK_IMAGE_KEY && process.env.ARK_IMAGE_KEY.trim()) return process.env.ARK_IMAGE_KEY.trim();
  const candidates = [
    'D:/pet/.ark-image-key',
    resolve(root, '..', '.ark-image-key'),
    join(process.env.USERPROFILE || '', '.ark-image-key'),
  ];
  for (const p of candidates) {
    try {
      const t = (await readFile(p, 'utf8')).trim();
      if (t) return t;
    } catch (_) { /* 继续找 */ }
  }
  throw new Error('缺少 ARK_IMAGE_KEY（环境变量或 D:/pet/.ark-image-key）');
}

let SECRET = '';
function scrub(s) {
  let out = String(s == null ? '' : s);
  if (SECRET) out = out.split(SECRET).join('***');
  return out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***');
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) if (existsSync(p)) return p;
  return '';
}

// ───────────────────────────── 生成 ─────────────────────────────
async function generateOne(entry, key, refDataUri) {
  const spec = TARGET[entry.kind];
  const body = {
    model: MODEL,
    prompt: entry.prompt,
    size: spec.gen,
    response_format: 'url',
    watermark: false,
  };
  if (refDataUri) body.image = refDataUri;

  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const r = await fetch(BASE + '/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
      const text = await r.text();
      if (!r.ok) {
        throw new Error('HTTP ' + r.status + ' ' + scrub(text).replace(/\s+/g, ' ').slice(0, 180));
      }
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new Error('返回不是 JSON：' + scrub(text).slice(0, 120)); }
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('没有返回图片 URL');
      const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!img.ok) throw new Error('下载图片 HTTP ' + img.status);
      const buf = Buffer.from(await img.arrayBuffer());
      const magic = imageMagic(buf);
      if (!magic || buf.length < 8 * 1024) throw new Error('返回的图片无效（' + buf.length + ' bytes）');
      await writeFile(join(rawDir, entry.name), buf);
      console.log(`✓ ${entry.name}  ${spec.gen}  ${fmtKB(buf.length)}  → .raw/`);
      return { ok: true };
    } catch (e) {
      lastErr = e;
      const msg = scrub(e && e.message ? e.message : e);
      if (attempt < MAX_ATTEMPTS) {
        const wait = 2000 * attempt;
        console.log(`… ${entry.name} 第 ${attempt}/${MAX_ATTEMPTS} 次失败：${msg}；${wait / 1000}s 后重试`);
        await sleep(wait);
      }
    }
  }
  return { ok: false, error: scrub(lastErr && lastErr.message ? lastErr.message : lastErr) };
}

async function runPool(items, limit, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

// ───────────────────────────── 压缩（headless Chrome + canvas） ─────────────────────────────
function stopChrome(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', timeout: 15000 });
    } else {
      child.kill('SIGKILL');
    }
  } catch (_) { /* 已退出 */ }
  return sleep(400);
}

async function shrinkJobs(jobs) {
  if (!jobs.length) return { saved: [], failed: [], timedOut: false };
  const chrome = findChrome();
  if (!chrome) throw new Error('找不到 Chrome/Edge：请设置 CHROME_PATH，或加 --no-shrink 保留 .raw/ 原图');
  const byName = new Map(jobs.map((j) => [j.name, j]));
  const profileDir = join(tmpdir(), `spg-v3-shrink-${process.pid}-${Date.now()}`);
  const saved = [];
  const failed = [];
  let resolveDone;
  const finished = new Promise((res) => { resolveDone = res; });
  let doneOnce = false;
  const finish = (v) => { if (!doneOnce) { doneOnce = true; resolveDone(v || {}); } };

  const page = `<!doctype html><meta charset="utf-8"><title>shrink</title>
<body style="margin:0;background:#111"><script>
(async () => {
  const jobs = ${JSON.stringify(jobs)};
  const failed = [];
  let done = 0;
  for (const job of jobs) {
    try {
      const img = new Image();
      img.src = '/raw/' + encodeURIComponent(job.name);
      await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) throw new Error('decode failed');
      const c = document.createElement('canvas');
      c.width = job.w; c.height = job.h;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const ix = Math.round(iw * (job.crop || 0));
      const iy = Math.round(ih * (job.crop || 0));
      const aw = iw - ix * 2, ah = ih - iy * 2;
      const ar = job.w / job.h;
      let sw = aw, sh = ah, sx = ix, sy = iy;
      if (sw / sh > ar) { sw = Math.round(sh * ar); sx += Math.round((aw - sw) / 2); }
      else { sh = Math.round(sw / ar); sy += Math.round((ah - sh) / 2); }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, job.w, job.h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', job.q));
      if (!blob || !blob.size) throw new Error('encode failed');
      const res = await fetch('/save?name=' + encodeURIComponent(job.name), { method: 'POST', body: blob });
      if (!res.ok) throw new Error('save HTTP ' + res.status);
      done++;
    } catch (e) {
      failed.push(job.name + ': ' + (e && e.message ? e.message : String(e)));
    }
  }
  try { await fetch('/done', { method: 'POST', body: JSON.stringify({ done, failed }) }); } catch (_) {}
})();
</script></body>`;

  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
        return res.end(page);
      }
      if (u.pathname.startsWith('/raw/')) {
        const name = decodeURIComponent(u.pathname.slice('/raw/'.length));
        if (!byName.has(name)) { res.writeHead(404, { connection: 'close' }); return res.end('no'); }
        const buf = await readFile(join(rawDir, name));
        const magic = imageMagic(buf);
        const ct = magic === 'png' ? 'image/png' : magic === 'webp' ? 'image/webp' : 'image/jpeg';
        res.writeHead(200, { 'content-type': ct, 'content-length': buf.length, connection: 'close' });
        return res.end(buf);
      }
      if (u.pathname === '/save' && req.method === 'POST') {
        const name = u.searchParams.get('name') || '';
        const job = byName.get(name);
        if (!job) { res.writeHead(400, { connection: 'close' }); return res.end('bad name'); }
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const buf = Buffer.concat(chunks);
        if (buf.length < 500 || buf[0] !== 0xff || buf[1] !== 0xd8) {
          res.writeHead(400, { connection: 'close' });
          return res.end('bad jpeg');
        }
        let before = 0;
        try { before = (await stat(join(rawDir, name))).size; } catch (_) {}
        const dim = jpegSize(buf);
        await writeFile(join(outDir, name + '.jpg'), buf);
        saved.push({ name, bytes: buf.length, before });
        const cropNote = job.crop ? `，裁边 ${Math.round(job.crop * 100)}%` : '';
        console.log(`  ↓ ${name}  ${dim ? dim.w + 'x' + dim.h : job.w + 'x' + job.h}  ${fmtKB(buf.length)}（原 ${fmtKB(before)}${cropNote}）`);
        res.writeHead(200, { connection: 'close' });
        return res.end('ok');
      }
      if (u.pathname === '/done' && req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) {}
        res.writeHead(200, { connection: 'close' });
        res.end('ok');
        finish(body);
        return;
      }
      res.writeHead(404, { connection: 'close' });
      res.end('no');
    } catch (e) {
      console.error('压缩服务出错：' + scrub(e && e.message ? e.message : e));
      try { res.writeHead(500, { connection: 'close' }); res.end('err'); } catch (_) {}
    }
  });

  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const port = server.address().port;
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    '--disable-extensions', '--disable-background-networking', '--mute-audio',
    '--remote-debugging-port=0', '--user-data-dir=' + profileDir,
    'http://127.0.0.1:' + port + '/',
  ], { stdio: 'ignore' });

  const TIMEOUT_MS = 240000;
  let timer = null;
  const timeoutPromise = new Promise((res) => {
    timer = setTimeout(() => res({ timeout: true }), TIMEOUT_MS);
  });
  const result = await Promise.race([finished, timeoutPromise]);
  if (timer) clearTimeout(timer);

  await stopChrome(child);
  try { server.close(); server.closeAllConnections?.(); } catch (_) {}
  await sleep(250);
  try { await rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (_) { /* 临时目录，忽略锁 */ }

  const timedOut = !!result.timeout;
  const savedNames = new Set(saved.map((s) => s.name));
  const failedNames = [];
  if (timedOut) {
    for (const j of jobs) if (!savedNames.has(j.name)) failedNames.push(j.name + ': 压缩超时');
  } else {
    for (const f of result.failed || []) failedNames.push(String(f));
    for (const j of jobs) {
      if (!savedNames.has(j.name) && !failedNames.some((f) => String(f).startsWith(j.name + ':'))) {
        failedNames.push(j.name + ': 压缩未完成');
      }
    }
  }
  return { saved, failed: failedNames, timedOut };
}

// ───────────────────────────── 验收 ─────────────────────────────
async function checkFiles(entries, { verbose = false } = {}) {
  let total = 0;
  const rows = [];
  const missing = [];
  const bad = [];
  for (const e of entries) {
    const p = join(outDir, e.name + '.jpg');
    const info = await fileInfo(p);
    const t = TARGET[e.kind];
    if (!info) {
      missing.push(e.name);
      if (verbose) console.log(`  ✗ ${e.name}  缺失`);
      continue;
    }
    total += info.bytes;
    const okDim = info.magic === 'jpeg' && info.dim && info.dim.w === t.w && info.dim.h === t.h;
    if (!okDim) bad.push(`${e.name}: ${info.dim ? info.dim.w + 'x' + info.dim.h : '不是有效 JPEG'}（期望 ${t.w}x${t.h}）`);
    rows.push({ name: e.name, kind: e.kind, bytes: info.bytes, dim: info.dim, okDim });
    if (verbose) {
      console.log(`  ${okDim ? '✓' : '!'} ${e.name.padEnd(24)} ${info.dim ? (info.dim.w + 'x' + info.dim.h).padEnd(9) : 'invalid  '} ${fmtKB(info.bytes)}`);
    }
  }
  const sq = rows.filter((r) => r.kind !== 'scene').map((r) => r.bytes);
  const sc = rows.filter((r) => r.kind === 'scene').map((r) => r.bytes);
  const range = (a) => (a.length ? `${fmtKB(Math.min(...a))}–${fmtKB(Math.max(...a))}` : '—');
  return { rows, missing, bad, total, sqRange: range(sq), scRange: range(sc) };
}

async function cmdCheck() {
  const res = await checkFiles(MANIFEST, { verbose: true });
  // 额外文件提示（只提示，不算失败）
  let extras = [];
  try {
    const files = (await readdir(outDir)).filter((f) => f.endsWith('.jpg'));
    extras = files.filter((f) => !BY_NAME.has(f.replace(/\.jpg$/, '')));
  } catch (_) { /* 目录不存在 */ }
  console.log('─'.repeat(56));
  console.log(`应有 ${MANIFEST.length} 张：存在 ${res.rows.length}，缺失 ${res.missing.length}，尺寸/格式异常 ${res.bad.length}`);
  console.log(`总大小 ${fmtMB(res.total)}（方图 ${res.sqRange}；场景 ${res.scRange}）`);
  if (res.missing.length) console.log('缺失：' + res.missing.join(', '));
  if (res.bad.length) console.log('异常：\n  ' + res.bad.join('\n  '));
  if (extras.length) console.log('额外文件（不在清单内）：' + extras.join(', '));
  const rawLeft = existsSync(rawDir) ? await readdir(rawDir) : [];
  if (rawLeft.length) console.log(`.raw/ 残留 ${rawLeft.length} 个（重跑会自动续压）：${rawLeft.join(', ')}`);
  return res.missing.length === 0 && res.bad.length === 0;
}

// ───────────────────────────── 主流程 ─────────────────────────────
async function main() {
  if (hasFlag('help') || hasFlag('h')) {
    console.log(USAGE);
    return;
  }

  if (hasFlag('list')) {
    console.log(`共 ${MANIFEST.length} 张（朋友 ${FRIENDS.length} / 物件 ${OBJECTS.length} / 场景 ${SCENES.length} / 邮局 ${MAIL_ART.length}）`);
    for (const e of MANIFEST) {
      const t = TARGET[e.kind];
      console.log(`  ${e.name.padEnd(26)} ${t.w}x${t.h}  ← 生成 ${t.gen}, q=${t.q}`);
    }
    return;
  }

  if (hasFlag('check')) {
    const ok = await cmdCheck();
    if (!ok) process.exitCode = 1;
    return;
  }

  const only = optValue('only');
  const selected = selectEntries(only);
  const force = hasFlag('force');
  const noShrink = hasFlag('no-shrink');
  const keepRaw = hasFlag('keep-raw');
  const shrinkOnly = hasFlag('shrink-only');
  const conc = Math.max(1, Math.min(4, Number(optOf('concurrency', '4')) || 4));
  const refPath = optOf('ref', '');
  if (Number(optOf('concurrency', '4')) > 4) console.log('（并发上限 4，已按 4 执行）');

  await mkdir(outDir, { recursive: true });
  await mkdir(rawDir, { recursive: true });

  // 1) 分类：已有成品跳过；.raw 有残留则续压；其余排队生成
  const skip = [];
  const resume = [];
  const todo = [];
  for (const e of selected) {
    const finalExists = existsSync(join(outDir, e.name + '.jpg'));
    const rawExists = existsSync(join(rawDir, e.name));
    if (force) { todo.push(e); continue; }
    if (shrinkOnly) { if (rawExists) resume.push(e); else if (finalExists) skip.push(e); continue; }
    if (finalExists) { skip.push(e); continue; }
    if (rawExists) { resume.push(e); continue; }
    todo.push(e);
  }

  console.log(`目标 ${selected.length} 张｜待生成 ${todo.length}｜已有跳过 ${skip.length}｜续压 ${resume.length}｜并发 ${conc}｜压缩 ${noShrink ? '关' : '开'}`);
  if (shrinkOnly && !resume.length && !skip.length) console.log('.raw/ 里没有可续压的原图');

  // 2) 生成（需要 key 时才读取；绝不打印）
  const failedGen = [];
  const generated = [];
  if (todo.length && !shrinkOnly) {
    let key;
    try {
      key = await readKey();
      SECRET = key;
    } catch (e) {
      console.error('✗ ' + scrub(e.message));
      console.error('  API 不可用：未生成任何图片（不会伪造素材）。');
      process.exitCode = 1;
      return;
    }

    let refDataUri = '';
    if (refPath) {
      try {
        const buf = await readFile(refPath);
        const ext = refPath.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
        refDataUri = 'data:image/' + ext + ';base64,' + buf.toString('base64');
        console.log(`画风参考图：${refPath}（${fmtKB(buf.length)}）`);
      } catch (e) {
        console.error('✗ 读取 --ref 失败：' + scrub(e.message));
        process.exitCode = 1;
        return;
      }
    }

    let finishedCount = 0;
    await runPool(todo, conc, async (entry) => {
      const r = await generateOne(entry, key, refDataUri);
      finishedCount++;
      if (r.ok) generated.push(entry.name);
      else {
        failedGen.push(entry.name + ': ' + r.error);
        console.error(`✗ ${entry.name} 重试 ${MAX_ATTEMPTS} 次仍失败：${r.error}`);
      }
      if (finishedCount % 4 === 0 || finishedCount === todo.length) {
        console.log(`  进度 ${finishedCount}/${todo.length}`);
      }
    });
  }

  // 3) 压缩：本次生成的 + 续压的 .raw
  const shrinkEntries = selected.filter((e) => {
    if (noShrink) return false;
    const rawExists = existsSync(join(rawDir, e.name));
    if (!rawExists) return false;
    const finalExists = existsSync(join(outDir, e.name + '.jpg'));
    if (force) return true;
    if (generated.includes(e.name)) return true;
    if (resume.some((r) => r.name === e.name)) return true;
    // 已有成品但残留 .raw（上次清理失败）：不重压，留给清理
    return !finalExists;
  });
  const shrinkJobsList = shrinkEntries.map((e) => ({
    name: e.name,
    w: TARGET[e.kind].w,
    h: TARGET[e.kind].h,
    q: e.q || TARGET[e.kind].q,
    crop: e.crop || 0,
  }));

  let shrinkRes = { saved: [], failed: [], timedOut: false };
  let shrinkErr = '';
  if (shrinkJobsList.length && !noShrink) {
    console.log(`压缩 ${shrinkJobsList.length} 张（headless Chrome canvas）：`);
    try {
      shrinkRes = await shrinkJobs(shrinkJobsList);
    } catch (e) {
      shrinkErr = scrub(e && e.message ? e.message : e);
      console.error('✗ 压缩失败：' + shrinkErr);
    }
  }

  // 4) 清理 .raw：成功压完的删掉，失败的留着给下次续压
  const shrinkFailedNames = new Set(shrinkRes.failed.map((f) => String(f).split(':')[0]));
  const shrinkSavedNames = new Set(shrinkRes.saved.map((s) => s.name));
  if (!keepRaw) {
    for (const e of shrinkEntries) {
      const rawPath = join(rawDir, e.name);
      if (shrinkSavedNames.has(e.name) && !shrinkFailedNames.has(e.name)) {
        try { await unlink(rawPath); } catch (_) {}
      }
    }
    // 万一还有「成品已在、raw 残留」的过期原图：安全起见保留（避免误删未验收的源图）
    try {
      const left = await readdir(rawDir);
      if (!left.length) await rm(rawDir, { recursive: true, force: true });
    } catch (_) {}
  }

  // 5) 汇总 + 验收
  const failedShrink = shrinkFailedNames.size ? [...shrinkFailedNames].map((n) => n + ': 压缩失败') : [];
  const failedAll = [...failedGen, ...failedShrink];
  if (shrinkErr) failedAll.push('压缩: ' + shrinkErr);
  const res = await checkFiles(selected);
  const missing = res.missing;
  const rawLeft = existsSync(rawDir) ? await readdir(rawDir) : [];

  console.log('─'.repeat(56));
  console.log(`本次：生成 ${generated.length}｜跳过 ${skip.length}｜失败 ${failedAll.length}｜压缩 ${shrinkRes.saved.length}/${shrinkJobsList.length}`);
  if (shrinkRes.saved.length) {
    const before = shrinkRes.saved.reduce((a, b) => a + b.before, 0);
    const after = shrinkRes.saved.reduce((a, b) => a + b.bytes, 0);
    console.log(`体积：原图 ${fmtMB(before)} → 成品 ${fmtMB(after)}`);
  }
  console.log(`清单验收（本次范围 ${selected.length} 张）：存在 ${res.rows.length}/${selected.length}｜缺失 ${missing.length}｜异常 ${res.bad.length}｜总大小 ${fmtMB(res.total)}`);
  if (selected.length === MANIFEST.length) {
    console.log(`  （全量：方图 ${res.sqRange}；场景 ${res.scRange}）`);
  }
  if (missing.length) console.log('缺失：' + missing.join(', '));
  if (res.bad.length) console.log('异常：\n  ' + res.bad.join('\n  '));
  if (failedAll.length) console.log('失败项：\n  ' + failedAll.join('\n  '));
  if (rawLeft.length) console.log(`.raw/ 残留 ${rawLeft.length} 个（重跑续压）：${rawLeft.join(', ')}`);
  if (noShrink && rawLeft.length) console.log('.raw/ 原图已保留（--no-shrink）；可再跑 --shrink-only 压缩。');

  if (failedAll.length || missing.length || res.bad.length) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error('✗ ' + scrub(e && e.stack ? e.stack : e));
  process.exitCode = 1;
}
