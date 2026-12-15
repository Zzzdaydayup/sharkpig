#!/usr/bin/env node
/**
 * design/travel-v5/gen-charms-a.mjs —— V5 扭蛋小生灵 A 组：8 SSR + 12 SR 透明贴片
 *
 * 产物（assets/travel/v5/charm-<id>.png，真 RGBA 透明底）：
 *   SSR 8：cloud, moon_cat, crane, sun_lamp, dew, star_snail, chime_ray, tea_time
 *   SR 12：snore_pot, salt, postmark, snowball, music_box, cactus, candle,
 *          magnifier, compass, pudding, wind_chime, knit_spider
 *
 * 流程：
 *   1) Seedream（doubao-seedream-5-0-pro-260628）出 1024×1024 原图，背景纯品红 #FF00FF。
 *      原图存 design/travel-v5/raw-charms-a/<id>.jpg。
 *   2) cutout-charms-a.py（基于 design/scene/cutout-v4.py）：按品红度做软 alpha + 反预乘去粉边
 *      + 预乘 LANCZOS 缩放，居中放进 512×512 透明方形画布（SSR pad 0.07；SR pad 0.115）；
 *      再用 optimize-charms-a.py 把体积压到 30–150KB（仅压 RGB，alpha 原样保留）。
 *   3) 验收：RGBA、512×512、四角 alpha=0、真透明比例、可见区无残留品红、主体占比。
 *      失败自动重生成，最多 3 轮；仍失败则明确报告，不伪造素材。
 *
 * 用法：
 *   node design/travel-v5/gen-charms-a.mjs                       # 生成/补齐 20 张（已有 PNG 跳过）
 *   node design/travel-v5/gen-charms-a.mjs --only cloud,dew      # 只做指定 id
 *   node design/travel-v5/gen-charms-a.mjs --force               # 强制重新生成原图+抠图
 *   node design/travel-v5/gen-charms-a.mjs --raw-only --force    # 只出原图
 *   node design/travel-v5/gen-charms-a.mjs --cut-only            # 不调 API，用已有原图重抠
 *   node design/travel-v5/gen-charms-a.mjs --check               # 只验收现有 20 张 PNG
 *   node design/travel-v5/gen-charms-a.mjs --jobs 4              # 并发数（默认 4）
 *
 * Key：优先环境变量 ARK_IMAGE_KEY，其次 D:/pet/.ark-image-key（再退到仓库上级目录与 ~/.ark-image-key）。
 *      脚本不会打印、写入或提交 key；错误信息里的 key 会被打码。
 * 写范围：assets/travel/v5/charm-<id>.png、design/travel-v5/ 下本脚本、prompts/报告与 raw-charms-a/ 原图。
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/v5');
const rawDir = join(here, 'raw-charms-a');
// 本地增强版（基于 design/scene/cutout-v4.py）：清最外圈 JPEG 杂点 + 稳健裁切（crane 曾因 1px 杂点不居中）
const cutScript = join(here, 'cutout-charms-a.py');
const optScript = join(here, 'optimize-charms-a.py');
const reportPath = join(here, 'charms-a-report.json');
const PY = process.env.PYTHON || 'python';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
const GEN_SIZE = '1024x1024';
const OUT_SIZE = 512;
const MAX_ROUNDS = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const argv = process.argv.slice(2);
const hasFlag = (n) => argv.includes('--' + n);
const optValue = (n) => {
  const i = argv.indexOf('--' + n);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error(`--${n} 需要一个值`);
  return v;
};
const optNum = (n, def) => {
  const v = optValue(n);
  if (v == null) return def;
  const x = Number(v);
  if (!Number.isFinite(x) || x < 1) throw new Error(`--${n} 需要正整数`);
  return Math.floor(x);
};

// 共用画风 + 纯品红底 + 严禁项。参考 assets/travel/room.jpg / yard.jpg 的暖色手绘绘本风。
const STYLE = [
  '温暖治愈的手绘绘本插画，水彩与彩铅结合的质感：柔和的晕染、细腻的纸面颗粒和淡淡彩铅笔触；主体用均匀干净的深棕色细描边勾勒，细节清晰；整体为 2D 平面绘本风，不写实、不做 3D 渲染。',
  '配色与 assets/travel/room.jpg、yard.jpg 一致：暖奶油、蜂蜜黄、赭石、砖红、浅橘、鼠尾草绿，点缀少量雾霾蓝、青绿与暗靛蓝；暖色低饱和、柔和干净，不要荧光色。',
  '画面中只有一只（或一件）主体，完整、居中，占画面约三分之二，四周留出充足纯品红背景；主体不贴边、不被裁切，外轮廓清晰完整；不要底座、不要地面、不要投影。',
  '背景必须是完全平坦、均匀的纯品红色 #FF00FF，从中心到四边四角一致；背景上没有任何渐变、纹理、水彩晕染、纸张颗粒、地面、投影、阴影、外发光、白色贴边、白色描边或边框。',
  '画面中绝对不能出现任何文字、字母、数字、标点、签名、Logo、水印、标签或边框；主体上不要出现品红、玫红、荧光粉、紫红色；不要出现其他角色或多余杂物。',
  '主体外轮廓只到深棕色细描边为止，描边外直接是纯品红背景：绝对不要白色/奶油色贴纸边、不要白色描边、不要纸白边、不要外框。',
].join('');

const SSR_NOTE = '这是一只 SSR 珍藏小生灵：描绘得更精致、细节更丰富，带一点温柔的小魔法感；点缀的小星光要贴近主体、完整落在画面内，不要有外发光。';
const SR_NOTE = '这是一件 SR 珍藏小物：小巧精致、细节可爱，整体干净利落，没有多余装饰。';

/** 20 个 charm 的提示词与抠图参数。pad 是四周留白比例（SSR 略大、SR 略小巧）。 */
export const CHARMS = [
  // ───────────── SSR 8 ─────────────
  {
    id: 'cloud', rarity: 'SSR', name: '糖霜云', pad: 0.07,
    prompt: '一只睡着的小云朵精灵：圆滚滚的奶油白蓬松云朵身体，像一小团糖霜或棉花糖，边缘是柔软的云瓣，云身有淡淡的蜂蜜色阴影和雾霾蓝的柔和暗部；闭着眼睛，长长的弯睫毛，嘴角挂着甜甜的微笑，两只小小的云朵手揣在身前，脸颊有淡淡的暖杏色红晕。云朵下方轻轻落着四五滴小小的雾霾蓝雨滴（水滴圆润、带高光）。云身撒着一层细白糖霜般的颗粒，周围点缀三四颗很小的暖金色小星点。',
  },
  {
    id: 'moon_cat', rarity: 'SSR', name: '月光猫', pad: 0.07,
    prompt: '一只蜷着打盹的小白猫（月光猫）：圆润的白色小猫趴着，闭着眼睛，头枕在前爪上，一条蓬松的尾巴绕到身前；毛色是暖奶油白，暗部带一点雾霾蓝和暖灰的柔和阴影；额头正中央有一枚小小的暖金色月牙印记，耳朵内侧是淡淡的暖杏色；脖子上系着一根细红绳，挂着一枚小小的黄铜月牙吊坠。身旁依偎着一弯浅金色的月牙，周围点缀两三颗小小的暖金色星星。',
  },
  {
    id: 'crane', rarity: 'SSR', name: '纸鹤邮差', pad: 0.075,
    prompt: '一只纸鹤邮差：用暖奶油色纸折成的小纸鹤，纸面有淡淡的米黄与蜂蜜色阴影、清晰的折痕和一点手绘纸纹；纸鹤微微前倾、像正轻轻飞着，翅膀半张；尖尖的喙里叼着一只小小的奶油色信封，信封上有一枚小小的砖红色火漆印（印面压着一片小叶子图案，没有文字）；纸鹤身上斜挎着一只赭棕色的小邮差包，包盖上有一枚小黄铜扣；头顶戴着一顶小小的砖红色邮差帽。周围飘着两三颗小小的暖金色星点。',
  },
  {
    id: 'sun_lamp', rarity: 'SSR', name: '小太阳灯', pad: 0.07,
    prompt: '一盏小太阳灯：圆圆的、像小太阳一样的暖橘黄色玻璃灯罩，太阳圆脸上有弯弯的眯笑眼和温柔的小微笑，脸颊是淡淡暖杏色；圆脸周围有一圈短短的、圆润的太阳光芒，像花瓣一样，光芒从蜂蜜黄过渡到浅橘；太阳灯坐在一个小小的暖棕色木质灯座上，灯座旁垂着一根细细的黄铜拉绳，绳头是一颗小木珠；灯罩内部透出温暖的蜂蜜色光感，但不要向背景外发光。周围点缀两三颗小小的暖金色星点。',
  },
  {
    id: 'dew', rarity: 'SSR', name: '露水精灵', pad: 0.07,
    prompt: '一只草叶上的小绿芽精灵（露水精灵）：圆滚滚的嫩绿色小身体，像一颗饱满的小豆芽；头顶长着两片小小的嫩叶，叶尖带一点暖黄；眼睛又大又亮（深棕色瞳孔带高光），露出开心的微笑，脸颊有淡淡暖杏色；小小的手和脚抱着一片弯弯的长草叶，坐在草叶上；草叶是清透的鼠尾草绿，叶脉清晰；叶尖上托着一颗圆润晶莹的露珠（浅蓝白高光），旁边还有一朵小小的奶油白色雏菊和一颗更小的露珠。周围点缀两三颗暖金色小星点。',
  },
  {
    id: 'star_snail', rarity: 'SSR', name: '星屑蜗牛', pad: 0.07,
    prompt: '一只星屑蜗牛：圆润可爱的小蜗牛，身体是暖奶油色、带一点浅杏色阴影，两只小小的触角顶端是圆圆的眼睛，温柔地微笑；它背上的大蜗牛壳里藏着一小片银河：深靛蓝到蓝绿色的夜空底色，壳上有螺旋状的淡蓝色星云、细细的银河带，以及好多颗暖金色和奶油白的小星星、小十字星；壳的顶端有一弯小小的金黄色月牙；蜗牛身后留下一串细碎的暖金色星屑和两三颗小星星，像一条短短的星路。壳的轮廓完整、深棕细描边。',
  },
  {
    id: 'chime_ray', rarity: 'SSR', name: '风铃鳐', pad: 0.07,
    prompt: '一只风铃鳐：一只圆润可爱的小鳐鱼，身体像一只暖暖的小风筝，两边是柔软展开的三角形胸鳍，尾巴细长；背面是雾霾蓝到青绿色的柔和渐变，带一点奶油色斑点，肚皮是暖奶油色；两只小眼睛弯弯的带着笑意，脸颊有淡淡暖杏色；尾巴尖系着一根细绳，绳下挂着一串小小的黄铜风铃：三根短短的圆润黄铜管铃、中间一颗小木珠、下面一张空白的奶油色小纸签（纸签上没有字）；鳐鱼身旁有两三条浅蓝色的水流弧线，周围点缀两三颗暖金色小星点和一颗小海星。',
  },
  {
    id: 'tea_time', rarity: 'SSR', name: '时间茶壶', pad: 0.07,
    prompt: '一把时间茶壶：圆润的奶油色陶瓷小茶壶，壶身有暖蜂蜜色和浅赭石的柔和阴影，壶嘴短而微翘，壶把是一个圆润的环，壶盖上有一颗小小的黄铜星形壶钮；壶身正面画着一枚小小的圆形钟面图案，只有两根深棕色指针，没有数字；壶颈上系着一根细红绳和一枚小小的黄铜怀表；从壶嘴袅袅升起一缕暖白色的蒸汽，蒸汽在半空中卷成一朵小云，云里托着一个圆形的小钟面（只有两根深棕色指针，没有数字）；茶壶旁边有一颗小小的暖金色星点，壶身有手绘高光。',
  },

  // ───────────── SR 12 ─────────────
  {
    id: 'snore_pot', rarity: 'SR', name: '打鼾茶壶', pad: 0.115,
    prompt: '一把打鼾的瞌睡茶壶：圆滚滚的砖橘色小陶茶壶，壶身带一点暖赭石和奶油色高光；壶身上有一张睡着的小脸：闭着的弯弯眼睛、微微张开的圆圆小嘴、淡淡暖杏色脸颊；壶盖上歪戴着一顶奶油色毛线睡帽，帽尖垂着一颗小绒球；壶嘴和壶把圆润；从壶嘴冒出两三个半透明的奶油白色小睡泡，轻轻飘起，旁边有一颗小小的暖金色星星。整体小巧可爱。',
  },
  {
    id: 'salt', rarity: 'SR', name: '海盐瓶', pad: 0.115,
    prompt: '一只海盐瓶：小巧的透明玻璃盐瓶，瓶身微微泛着海雾蓝和奶油色，里面装满奶油白的粗盐粒；瓶口是一个小小的黄铜色带孔撒盐盖；瓶身贴着一张空白的奶油色小标签，标签上只画着一道小小的蓝色海浪和一枚小贝壳图案，没有任何文字；瓶身旁边靠着一把小木盐勺，勺里有一点盐，瓶脚下散落着几颗粗盐粒；瓶颈系着一根细细的麻绳和一颗小小的贝壳吊坠。',
  },
  {
    id: 'postmark', rarity: 'SR', name: '邮戳印章', pad: 0.115,
    prompt: '一枚小邮戳印章：一把圆头木柄邮戳印章，手柄是暖赭棕色木头、圆润有木纹，下面连接黄铜箍和圆形印章底座；印章旁边放着一个圆形小印台，砖红色印泥、暖木盒边；印章边靠着一张小小的奶油色纸片，纸上盖着一枚圆圆的砖红色邮戳图案：圆圈、两道波浪邮戳线和一颗小星，没有任何文字或数字；印章旁点缀一片小叶子。',
  },
  {
    id: 'snowball', rarity: 'SR', name: '雪球', pad: 0.115,
    prompt: '一个圆滚滚的小雪球：蓬松雪白的雪球，带一点雾霾蓝的柔和阴影和细雪颗粒质感；雪球上有一张可爱的小脸：圆圆的黑亮眼睛、小小的微笑、淡淡的暖杏色脸颊；雪球顶部和侧面有一点松软的积雪，脖子上围着一条短短的砖红色与奶油色条纹毛线围巾，围巾尾端垂下来；旁边有一小枝深绿的松枝和两三片小雪花；只画一个圆圆的雪球，不要堆雪人，不要胡萝卜，不要地面阴影。',
  },
  {
    id: 'music_box', rarity: 'SR', name: '音乐盒', pad: 0.115,
    prompt: '一只小音乐盒：暖蜂蜜棕色的方形小木盒，边角圆润，木纹细腻，四角包着小黄铜角；盒盖半开着，里面露出黄铜色的机芯齿轮和一面小小的奶油色圆盘；盒子侧面有一个小小的黄铜摇柄，带木握把；盒边靠着一片枫叶形的小木片；从打开的盒口飘出两三道暖金色的音浪弧线、两颗小星星和两个简单的手绘音符（没有文字）；整体精巧治愈。',
  },
  {
    id: 'cactus', rarity: 'SR', name: '小盆栽', pad: 0.115, rim: true,
    prompt: '一盆小仙人掌：圆滚滚的嫩绿色小仙人掌，身上有柔和的浅绿高光和几道淡黄绿色棱，短小的深棕细刺三两成簇；仙人掌顶着一朵小小的奶油白带橘黄花心的小花，两侧各伸出一个小小圆圆的分枝，像小手；花盆是暖砖橘色的陶盆，盆沿有一圈奶油色小点纹；花盆里铺着几颗暖色小石子，旁边放着一把小木铲，木铲上没有文字。整株仙人掌和陶盆的深棕细描边外直接是纯品红背景，不要白色贴纸边、不要白边或纸白边，不要给整幅插画加白色外轮廓。',
  },
  {
    id: 'candle', rarity: 'SR', name: '烛台', pad: 0.115,
    prompt: '一盏小烛台：一个圆润的砖红色与黄铜色小烛台，带一个小圆底盘和一侧的小圆环把手，盘沿有一点点融化的蜡滴；上面立着一根矮矮胖胖的奶油色蜡烛，蜡烛有柔和的蜡质高光，蜡烛侧面有一张小小的闭眼微笑的脸和淡淡暖杏色脸颊；顶端是一朵暖金色和亮橘色的水滴形烛火，烛火外只有一圈很淡的暖奶油黄光晕（不要淡紫、粉色或玫红色），不要扩散到背景；周围点缀两颗小星点。',
  },
  {
    id: 'magnifier', rarity: 'SR', name: '放大镜', pad: 0.115,
    prompt: '一把放大镜：圆形黄铜镜框的放大镜，镜片是清透的浅蓝玻璃，带一道白色高光和淡淡的暖色反光；镜框手柄是暖赭棕色木头，圆润带木纹，柄端有一个小孔和一圈细皮绳，皮绳上系着一枚小叶子吊坠；镜片里映着一片放大的嫩绿小树叶，叶脉清晰可见；整体略微倾斜，旁边点缀两颗小星点。',
  },
  {
    id: 'compass', rarity: 'SR', name: '小罗盘', pad: 0.115,
    prompt: '一个小罗盘：黄铜外壳的圆形小罗盘，盖子向后翻开，里面是奶油色表盘，表盘上有砖红色和深青色的菱形指针、一圈细小的刻度点和一枚小小的星芒图案，表盘上没有任何文字或数字；表盘玻璃有高光；罗盘顶部连着一个黄铜小圆环和一小段细皮绳与小流苏；外壳侧面有细小的雕花和一片小叶子纹样；旁边点缀两颗小星点。',
  },
  {
    id: 'pudding', rarity: 'SR', name: '布丁', pad: 0.115,
    prompt: '一只焦糖布丁：圆润的奶油黄色布丁，倒扣在奶油色的小瓷盘上，顶部浇着一层亮亮的琥珀色焦糖酱，焦糖沿着布丁边缘缓缓流下几道；布丁顶上挤着一小团奶油，放着一颗砖红色的小樱桃和一片小薄荷叶；布丁侧面有一张小小的弯眼微笑的脸；瓷盘边放着一把小黄铜勺；整体看起来软乎乎、弹弹的。布丁、瓷盘和勺子的深棕细描边外直接是纯品红背景；盘沿本身是奶油白，但盘子外面不要白色贴纸边、不要白边或纸白边。',
  },
  {
    id: 'wind_chime', rarity: 'SR', name: '风铃', pad: 0.115,
    prompt: '一串小风铃：顶部是一块小小的圆木片，下面用细麻绳吊着一只奶油白带浅雾霾蓝的玻璃风铃罩，像一朵倒扣的小花；罩口下悬着一个小木珠和一枚小小的黄铜铃舌，下面再垂着一张空白的奶油色小纸签和一粒小木珠；风铃罩上画着几道细细的暖金色小波纹；顶部木片旁系着一片小叶子吊饰；旁边有一两条轻柔的风的弧线。整串风铃完整居中，顶部挂绳和木片都在画面内。',
  },
  {
    id: 'knit_spider', rarity: 'SR', name: '织毛线的小蜘蛛', pad: 0.115,
    prompt: '一只织毛线的小蜘蛛：圆滚滚、毛茸茸的小蜘蛛，身体是暖奶油色和浅赭棕色，圆脑袋上有一张温柔的小脸：两只圆圆的黑亮眼睛带高光、小小的微笑、淡淡暖杏色脸颊，戴着圆圆的黄铜细框小眼镜；头戴一顶砖红色毛线小帽；八条圆润短短的小腿粗细均匀、深棕细描边，看起来一点也不可怕；前面的两条小腿举着两根细木织针，正在织一条砖红色与奶油色相间的条纹小围巾，围巾半成品搭在针上；身旁放着一团砖红色毛线球，一根毛线从球上牵出来；旁边点缀两颗小星点。',
  },
];

const BY_ID = new Map(CHARMS.map((c) => [c.id, c]));

let SECRET = '';
function scrub(s) {
  let out = String(s == null ? '' : s);
  if (SECRET) out = out.split(SECRET).join('***');
  return out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***');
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

function fmtKB(n) {
  return (n / 1024).toFixed(1) + 'KB';
}

function imageMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function runPython(args) {
  const r = spawnSync(PY, args, { encoding: 'utf8', timeout: 180000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (r.error) throw new Error('无法运行 python：' + r.error.message);
  if (r.status !== 0) {
    const tail = ((r.stderr || '') + '\n' + (r.stdout || '')).trim().split('\n').slice(-4).join(' | ');
    throw new Error(tail || 'python 退出码 ' + r.status);
  }
  return r.stdout || '';
}

function inspectPng(pngPath) {
  const out = runPython([cutScript, '--inspect', pngPath]).trim().split('\n').filter(Boolean);
  return JSON.parse(out[out.length - 1]);
}

function rawPathFor(id) {
  for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = join(rawDir, id + ext);
    if (existsSync(p)) return p;
  }
  return null;
}

function cutOne(c) {
  const rawPath = rawPathFor(c.id);
  if (!rawPath) throw new Error('缺少原图 raw-charms-a/' + c.id + '.jpg');
  const outPath = join(outDir, 'charm-' + c.id + '.png');
  // 第 5 个参数 rim：cactus 的 RAW 自带白色贴纸描边，抠图时一并剥掉（其余图无白边，不传）
  const cutArgs = [cutScript, rawPath, outPath, String(OUT_SIZE), String(c.pad)];
  if (c.rim) cutArgs.push('rim');
  const lines = runPython(cutArgs).trim().split('\n').filter(Boolean);
  const cutInfo = JSON.parse(lines[lines.length - 1]);
  // 体积优化：保留 RGBA 与 alpha，只压 RGB（zopfli / 轻量位深量化），目标 30–150KB
  const optOut = runPython([optScript, outPath, '--json']).trim();
  let optInfo = {};
  try {
    const arr = JSON.parse(optOut);
    optInfo = Array.isArray(arr) ? (arr[arr.length - 1] || {}) : (arr || {});
  } catch (_) {
    optInfo = { after: null, method: 'unknown' };
  }
  const info = inspectPng(outPath);
  info.opt = { before: cutInfo.bytes, after: optInfo.after, method: optInfo.method, alpha_preserved: optInfo.alpha_preserved };
  info.id = c.id;
  info.rarity = c.rarity;
  info.name = c.name;
  return info;
}

function validateInfo(c, info) {
  const problems = [];
  if (!info.rgba) problems.push('不是 RGBA');
  if (info.w !== OUT_SIZE || info.h !== OUT_SIZE) problems.push(`尺寸 ${info.w}x${info.h} ≠ ${OUT_SIZE}x${OUT_SIZE}`);
  if ((info.corners || []).some((x) => x !== 0)) problems.push('四角不是全透明');
  if ((info.alpha_pct?.transparent ?? 0) < 18) problems.push(`透明区域过少 ${info.alpha_pct?.transparent}%`);
  if ((info.alpha_pct?.semi ?? 100) < 0.5) problems.push('没有半透明抗锯齿边缘（可能硬切）');
  if ((info.magenta_left ?? 999) > 20) problems.push(`可见区残留品红 ${info.magenta_left}`);
  if (!info.bbox) problems.push('没有主体像素');
  else {
    const [x0, y0, x1, y1] = info.bbox;
    const bw = x1 - x0, bh = y1 - y0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    // 居中：主体包围盒中心偏离画布中心不超过画布 6%
    if (Math.abs(cx - OUT_SIZE / 2) > OUT_SIZE * 0.06 || Math.abs(cy - OUT_SIZE / 2) > OUT_SIZE * 0.06) {
      problems.push(`主体不居中（bbox 中心 ${cx.toFixed(0)},${cy.toFixed(0)}）`);
    }
    // 四周留透明边：主体不贴边
    if (x0 < 8 || y0 < 8 || x1 > OUT_SIZE - 8 || y1 > OUT_SIZE - 8) problems.push(`主体贴边 bbox=${info.bbox.join(',')}`);
    // 主体占比：最长边不低于 58%
    if (Math.max(bw, bh) < OUT_SIZE * 0.58) problems.push(`主体偏小（最长边 ${Math.max(bw, bh)}px）`);
  }
  if (info.bytes > 150 * 1024) problems.push(`文件超过 150KB（${fmtKB(info.bytes)}）`);
  if (info.bytes < 30 * 1024) problems.push(`文件小于 30KB（${fmtKB(info.bytes)}）`);
  return problems;
}

function describe(c, info) {
  const a = info.alpha_pct || {};
  const pct = info.content_pct ? `${info.content_pct.w}%x${info.content_pct.h}%` : '?';
  const opt = info.opt ? ` | 压缩=${info.opt.method}(${fmtKB(info.opt.before)}→${fmtKB(info.opt.after)})` : '';
  return `charm-${c.id}.png [${c.rarity} ${c.name}] ${info.w}x${info.h} ${info.mode} ${fmtKB(info.bytes)} | alpha 透明 ${a.transparent}% / 半透明 ${a.semi}% / 不透明 ${a.opaque}% | 四角=${(info.corners || []).join(',')} | 残留品红=${info.magenta_left} | 主体占画面 ${pct}${opt}`;
}

async function generateRaw(c, key) {
  const prompt = STYLE + '\n\n' + (c.rarity === 'SSR' ? SSR_NOTE : SR_NOTE) + '\n\n主体：' + c.prompt;
  const body = {
    model: MODEL,
    prompt,
    size: GEN_SIZE,
    response_format: 'url',
    watermark: false,
  };
  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const r = await fetch(BASE + '/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
      const text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + scrub(text).replace(/\s+/g, ' ').slice(0, 180));
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new Error('返回不是 JSON：' + scrub(text).slice(0, 120)); }
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('没有返回图片 URL');
      const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!img.ok) throw new Error('下载图片 HTTP ' + img.status);
      const buf = Buffer.from(await img.arrayBuffer());
      const magic = imageMagic(buf);
      if (!magic || buf.length < 8 * 1024) throw new Error('返回的图片无效（' + buf.length + ' bytes）');
      const ext = magic === 'png' ? '.png' : magic === 'webp' ? '.webp' : '.jpg';
      // 清掉旧的其它后缀原图，保证 rawPathFor 拿到最新这张
      for (const oldExt of ['.jpg', '.jpeg', '.png', '.webp']) {
        const old = join(rawDir, c.id + oldExt);
        if (oldExt !== ext && existsSync(old)) {
          try { const { unlink } = await import('node:fs/promises'); await unlink(old); } catch (_) { /* ignore */ }
        }
      }
      const rawPath = join(rawDir, c.id + ext);
      await writeFile(rawPath, buf);
      console.log(`  ✓ ${c.id} 原图 ${fmtKB(buf.length)} → raw-charms-a/${c.id}${ext}`);
      return rawPath;
    } catch (e) {
      lastErr = e;
      const msg = scrub(e && e.message ? e.message : e);
      if (attempt < 4) {
        const wait = 2500 * attempt;
        console.log(`  … ${c.id} 第 ${attempt}/4 次失败：${msg}；${wait / 1000}s 后重试`);
        await sleep(wait);
      }
    }
  }
  throw new Error(scrub(lastErr && lastErr.message ? lastErr.message : lastErr));
}

/** 对单只 charm 执行「生成 → 抠图 → 校验」，校验失败自动重生成（最多 MAX_ROUNDS 轮）。 */
async function makeOne(c, ctx) {
  const { key, force, rawOnly, cutOnly } = ctx;
  const outPath = join(outDir, 'charm-' + c.id + '.png');
  const hasPng = existsSync(outPath);
  if (!force && !cutOnly && hasPng) {
    try {
      const info = inspectPng(outPath);
      info.id = c.id; info.rarity = c.rarity; info.name = c.name;
      const problems = validateInfo(c, info);
      if (!problems.length) {
        console.log(`  · ${c.id} 已存在且通过校验，跳过（--force 重做）`);
        return { id: c.id, ok: true, skipped: true, info, problems: [] };
      }
      console.log(`  ! ${c.id} 已存在但校验未过：${problems.join('；')} → 重做`);
    } catch (e) {
      console.log(`  ! ${c.id} 已存在但无法读取（${scrub(e.message)}）→ 重做`);
    }
  }

  let lastProblems = [];
  let lastInfo = null;
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    try {
      if (!cutOnly && (force || !rawPathFor(c.id) || round > 1)) {
        if (!key) throw new Error('缺少 ARK_IMAGE_KEY');
        await generateRaw(c, key);
      }
      if (rawOnly) {
        return { id: c.id, ok: true, rawOnly: true, info: null, problems: [] };
      }
      if (!rawPathFor(c.id)) throw new Error('没有原图，且未生成（--cut-only 需要 raw-charms-a/' + c.id + '.jpg）');
      const info = cutOne(c);
      const problems = validateInfo(c, info);
      lastInfo = info;
      lastProblems = problems;
      if (!problems.length) {
        console.log(`  → ${describe(c, info)}`);
        return { id: c.id, ok: true, info, problems: [] };
      }
      console.log(`  ✗ ${c.id} 第 ${round} 轮校验未过：${problems.join('；')}`);
      if (cutOnly) break;
      // 让下一轮重生成原图
      await sleep(1500 * round);
    } catch (e) {
      lastProblems = [scrub(e && e.message ? e.message : e)];
      console.log(`  ✗ ${c.id} 第 ${round} 轮出错：${lastProblems[0]}`);
      if (cutOnly) break;
      await sleep(1500 * round);
    }
  }
  return { id: c.id, ok: false, info: lastInfo, problems: lastProblems };
}

async function cmdCheck(selected) {
  let ok = true;
  let total = 0;
  const rows = [];
  for (const c of selected) {
    const p = join(outDir, 'charm-' + c.id + '.png');
    if (!existsSync(p)) {
      console.log(`  ✗ charm-${c.id}.png 缺失`);
      rows.push({ id: c.id, ok: false, problems: ['缺失'] });
      ok = false;
      continue;
    }
    try {
      const info = inspectPng(p);
      info.id = c.id; info.rarity = c.rarity; info.name = c.name;
      total += info.bytes;
      const problems = validateInfo(c, info);
      console.log(`  ${problems.length ? '✗' : '✓'} ${describe(c, info)}${problems.length ? '  ← ' + problems.join('；') : ''}`);
      rows.push({ id: c.id, rarity: c.rarity, name: c.name, bytes: info.bytes, w: info.w, h: info.h, alpha_pct: info.alpha_pct, corners: info.corners, magenta_left: info.magenta_left, content_pct: info.content_pct, problems, ok: !problems.length });
      if (problems.length) ok = false;
    } catch (e) {
      console.log(`  ✗ charm-${c.id}.png 读取失败：${scrub(e.message)}`);
      rows.push({ id: c.id, ok: false, problems: [scrub(e.message)] });
      ok = false;
    }
  }
  console.log('─'.repeat(60));
  console.log(`小生灵 A 组 ${selected.length} 张：${ok ? '全部通过' : '存在问题'}｜总大小 ${fmtKB(total)}`);
  return { ok, total, rows };
}

async function main() {
  if (hasFlag('help') || hasFlag('h')) {
    console.log('用法：node design/travel-v5/gen-charms-a.mjs [--only id1,id2|all] [--force] [--raw-only] [--cut-only] [--check] [--jobs N]');
    return;
  }
  const only = optValue('only');
  let selected = CHARMS.slice();
  if (only && only !== 'all') {
    const tokens = only.split(',').map((s) => s.trim()).filter(Boolean);
    const bad = tokens.filter((t) => !BY_ID.has(t));
    if (bad.length) throw new Error(`未知的 --only 项：${bad.join(', ')}（可用：${CHARMS.map((c) => c.id).join(', ')}）`);
    selected = tokens.map((t) => BY_ID.get(t));
  }

  if (hasFlag('check')) {
    const res = await cmdCheck(selected);
    if (selected.length === CHARMS.length) {
      await writeFile(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), check: res }, null, 2) + '\n', 'utf8');
    }
    if (!res.ok) process.exitCode = 1;
    return;
  }

  await mkdir(outDir, { recursive: true });
  await mkdir(rawDir, { recursive: true });
  const force = hasFlag('force');
  const rawOnly = hasFlag('raw-only');
  const cutOnly = hasFlag('cut-only');
  const jobs = Math.min(8, optNum('jobs', 4));

  let key = null;
  if (!cutOnly) {
    try {
      key = await readKey();
      SECRET = key;
    } catch (e) {
      console.error('✗ ' + scrub(e.message));
      console.error('  API 不可用：未生成任何贴片（不会伪造素材）。');
      process.exitCode = 1;
      return;
    }
  }

  console.log(`V5 小生灵 A 组：${selected.length} 张，并发 ${jobs}${cutOnly ? '（只抠图）' : ''}${force ? '（强制重做）' : ''}`);
  const ctx = { key, force, rawOnly, cutOnly };
  const results = new Array(selected.length);
  let cursor = 0;
  async function worker() {
    while (true) {
      const i = cursor++;
      if (i >= selected.length) return;
      const c = selected[i];
      try {
        results[i] = await makeOne(c, ctx);
      } catch (e) {
        const msg = scrub(e && e.message ? e.message : e);
        console.error(`✗ ${c.id} 未捕获错误：${msg}`);
        results[i] = { id: c.id, ok: false, info: null, problems: [msg] };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, selected.length) }, () => worker()));

  const failed = results.filter((r) => !r.ok);
  console.log('─'.repeat(60));
  console.log(`本次完成 ${results.length - failed.length}/${results.length}，失败 ${failed.length}`);
  if (failed.length) {
    console.log('失败项：\n  ' + failed.map((r) => `${r.id}: ${(r.problems || []).join('；')}`).join('\n  '));
    process.exitCode = 1;
  }
  if (rawOnly) {
    console.log('仅出原图模式：未抠图；随后可跑 --cut-only 或默认模式生成 PNG。');
    return;
  }
  const check = await cmdCheck(selected);
  if (selected.length === CHARMS.length) {
    await writeFile(reportPath, JSON.stringify({
      generatedAt: new Date().toISOString(),
      model: MODEL,
      outSize: OUT_SIZE,
      rawSize: GEN_SIZE,
      results: results.map((r) => ({ id: r.id, ok: r.ok, skipped: !!r.skipped, problems: r.problems || [], info: r.info ? { bytes: r.info.bytes, w: r.info.w, h: r.info.h, alpha_pct: r.info.alpha_pct, corners: r.info.corners, magenta_left: r.info.magenta_left, content_pct: r.info.content_pct, bbox: r.info.bbox } : null })),
      check,
    }, null, 2) + '\n', 'utf8');
  }
  if (!check.ok) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error('✗ ' + scrub(e && e.stack ? e.stack : e));
  process.exitCode = 1;
}
