#!/usr/bin/env node
/**
 * design/travel-v5/gen-charms-b.mjs — V5 小生灵插画 B（4 SR + 16 R）透明贴片
 *
 * 产物（assets/travel/v5/charm-<id>.png，512×512 RGBA，真透明底）：
 *   SR：shell_radio / star_jar / ink / travel_pillow
 *   R ：stamp / paper_boat / keyring / badge / shell / button / feather / pebble /
 *       candy_wrap / dried_flower / ticket / map_scrap / bell / cap / clothespin / sticker
 *
 * 流程：
 *   1) Seedream（doubao-seedream-5-0-pro-260628）出 1024×1024 原图，纯品红 #FF00FF 底；
 *      原图留在 design/travel-v5/raw-charms-b/<id>.jpg（可追溯/可重抠）。
 *   2) design/travel-v5/cutout-charms-b.py 品红度软 alpha + 反预乘去粉边 + LANCZOS 缩小居中；
 *      超过 118000 字节时量化 RGB（保留 alpha / 半透明边）压到 20–120KB 区间。
 *   3) 验收：512×512 RGBA、四角 alpha=0、透明区≥20%、可见区残余品红≤20、20–120KB。
 *
 * 用法：
 *   node design/travel-v5/gen-charms-b.mjs                 # 生成/补齐全部 20 张
 *   node design/travel-v5/gen-charms-b.mjs --only ink,stamp --force
 *   node design/travel-v5/gen-charms-b.mjs --raw-only --force
 *   node design/travel-v5/gen-charms-b.mjs --cut-only        # 不调 API，用已有 raw 重抠
 *   node design/travel-v5/gen-charms-b.mjs --check           # 只验收
 *   node design/travel-v5/gen-charms-b.mjs --prompts         # 写 charms-b.md
 *   node design/travel-v5/gen-charms-b.mjs --report          # 写 charms-b-report.json
 * 可选：--concurrency 4 --raw-ref <image>（默认不传参考图，避免场景内容污染）
 *
 * Key：环境变量 ARK_IMAGE_KEY，其次 D:/pet/.ark-image-key（绝不打印/写盘/提交）。
 * 只写 assets/travel/v5/charm-*.png 与 design/travel-v5/ 下本任务文件；不跑 git。
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/v5');
const rawDir = join(here, 'raw-charms-b');
const cutScript = join(here, 'cutout-charms-b.py');
const mdPath = join(here, 'charms-b.md');
const reportPath = join(here, 'charms-b-report.json');
const PY = process.env.PYTHON || 'python';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
const GEN_SIZE = '1024x1024';
const OUT_SIZE = 512;
const MIN_BYTES = 20 * 1024;
const MAX_BYTES = 118000; // 安全线：保证十进制/二进制口径都 <=120KB
const MAX_ATTEMPTS = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const argv = process.argv.slice(2);
const hasFlag = (n) => argv.includes('--' + n);
const optOf = (n, def) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};

const STYLE = [
  '统一画风：2D 手绘绘本插画，暖色水彩＋彩铅质感，深棕色细描边（线条干净利落、略带手绘起伏），暖奶油、赭石、砖红、蜂蜜黄、浅鼠尾草绿为主色，与 assets/travel/room.jpg、yard.jpg 同属一套暖色绘本世界；物件内部有轻柔的水彩晕染、细淡的彩铅排线和一点点纸纹，色块干净温暖、不脏不糊；平面绘本感，不要写实光影、不要 3D 渲染、不要厚涂。',
  '背景必须是纯品红色（#FF00FF）的平涂纯色，从中心到四边、四角完全均匀一致：没有渐变、没有纹理、没有地面、没有投影、没有光晕、没有白边、没有外框、没有贴纸描边；画面里只有主体物件，完整居中，约占画面三分之二，不碰边、不被裁切，四周留一圈干净的品红底色；主体外轮廓清晰利落。',
  '不要出现任何文字、字母、数字、标题、标签文字、签名、水印、边框、画框、底托、桌面或地面；除主体物件自身的表情和花纹外，不要出现人物、动物或多余角色。',
].join('');

// pad = 内容包围盒之外的透明留边比例：SR 略大更精致，R 小巧但保持同一视觉体量。
const ITEMS = [
  // ───────────────────────── SR 4 ─────────────────────────
  {
    id: 'shell_radio',
    name: '贝壳收音机',
    rarity: 'SR',
    pad: 0.05,
    prompt: '一只掌心大小的贝壳收音机：圆润的海螺壳造型，奶油白与蜜桃粉的壳身，带一圈圈柔和的螺旋纹和贝壳棱；壳口处嵌着一个小小的暖棕色圆形喇叭网（细密小孔），旁边是一枚黄铜小旋钮和一个没有数字的小圆调频窗（窗里只有一根小小的金色指针和一颗星，绝不写刻度或数字）；壳顶伸出一根细细的短天线，顶端是一颗小金星星；底部有两枚小黄铜脚。壳身有一点点暖光感与细闪，像旧时光里的小收音机，尺寸精巧、细节丰富。只画这一件物体。',
  },
  {
    id: 'star_jar',
    name: '星星罐',
    rarity: 'SR',
    pad: 0.05,
    prompt: '一只圆滚滚的小玻璃星星罐：透明玻璃罐身，罐口塞着软木塞，瓶颈系着细细的麻绳和一个小小的米色布标签（标签上只画一颗小星星，没有字）；罐子里装满暖金色的小五角星和细碎的金色光点，像把一小片星空收进了罐子；罐身有几道奶油色玻璃高光，罐底泛着柔和的琥珀色光；罐子旁边散落着三四颗掉出来的小金星星。玻璃的透明感用暖色和浅蓝灰轻描，不要写实反光。只画这个星星罐和散落的小星星。',
  },
  {
    id: 'ink',
    name: '墨水瓶',
    rarity: 'SR',
    pad: 0.05,
    prompt: '一小瓶墨水和一支斜靠在瓶边的蘸水笔：矮胖的圆肩玻璃墨水瓶，瓶身透出深靛蓝的墨水，墨水里有一小圈金色细闪和一枚小月牙；瓶口是黄铜色小盖（盖沿有细纹），瓶口边缘沾了一小滴深蓝墨水；瓶身正面贴一张米白色小纸签，纸签上只画一个小小的信封和一片叶子图案（没有任何文字或数字）；一支细木杆蘸水笔斜靠在瓶旁，黄铜笔尖上沾着一滴墨，笔杆上系着一小截麻绳；旁边还有一两滴溅出的墨点。精致、安静、有小魔法感。只画墨水瓶、蘸水笔和墨点。',
  },
  {
    id: 'travel_pillow',
    name: '旅行枕',
    rarity: 'SR',
    pad: 0.055,
    prompt: '一只软乎乎的旅行枕：胖胖的 U 形颈枕，暖奶油色布面，边缘滚着浅鼠尾草绿滚边，侧面拼一块砖红色小布标（布标上只绣一颗小星星，没有字）；枕面中央用深棕细线绣着一对闭着的睡眼和一小团腮红，显得困困的、很安心；枕角有一枚小小的黄铜按扣和一段可调节的短布带；布面有细密的彩铅织物纹和几道柔和褶皱，像刚被抱过。只画这一只旅行枕。',
  },
  // ───────────────────────── R 16 ─────────────────────────
  {
    id: 'stamp',
    name: '小邮票',
    rarity: 'R',
    pad: 0.075,
    prompt: '一枚微微倾斜的小邮票：奶油色纸，四周是细密的齿孔花边（像刚撕下来的邮票），纸面有淡淡纤维和一点旧纸边；票面画着一幅迷你小画：一座砖红色小灯塔立在浅绿小坡上，旁边是淡蓝色海浪与一轮暖黄小太阳，角落里有一颗小金色星星；邮票一角压着半圈浅棕色波浪邮戳线（只是弯弯的线条，没有任何文字、数字或字母）；邮票边缘有一点自然的卷翘和浅棕描边。只画这一枚小邮票。',
  },
  {
    id: 'paper_boat',
    name: '纸船',
    rarity: 'R',
    pad: 0.075,
    prompt: '一只小小的折纸船：用米白色纸折成，船身有清晰的折痕和三角船帆，纸面印着极淡的砖红细条纹；船头微微翘起，中间折出的小帆旁插着一面小纸旗（旗上是一颗小星星，没有字）；纸船浮在一小滩浅蓝色水彩涟漪上，水波用两三道深棕细线和浅蓝水渍画出，旁边溅起两三滴小水珠；船身下方的水影用淡蓝灰软软带过。只画这只纸船和小水波。',
  },
  {
    id: 'keyring',
    name: '钥匙圈',
    rarity: 'R',
    pad: 0.07,
    prompt: '一串小钥匙圈：一个黄铜圆环，上面串着两把小钥匙和一个小挂饰——一把黄铜钥匙的钥匙头是四叶草形，一把红铜色小钥匙的钥匙头是叶子形，钥匙齿简单圆钝；挂饰是一枚小小的浅绿色珐琅圆牌（牌面只画一道白色小波浪和一颗小星，没有字），圆牌下垂着一小撮砖红色流苏；金属部分有暖黄铜高光和深棕细描边，局部带一点做旧的小划痕。只画这一串钥匙圈。',
  },
  {
    id: 'badge',
    name: '小徽章',
    rarity: 'R',
    pad: 0.085,
    prompt: '一枚圆圆的手绘珐琅小徽章：外圈是奶油色波浪花边和一圈黄铜细边，内圈是砖红与蜂蜜黄相间的太阳花瓣纹；正中央是一颗暖黄色的小星星，星星上有两只小圆点眼睛和一点点腮红，正眯眼笑着；星星下方衬着两片浅鼠尾草绿小叶子；徽章表面有几道柔和的珐琅釉面高光，边缘略厚、有小小黄铜底座感，背面不画。只画这一枚小徽章。',
  },
  {
    id: 'shell',
    name: '贝壳',
    rarity: 'R',
    pad: 0.08,
    prompt: '一枚漂亮的螺旋小海螺：奶油白到蜜桃粉的渐变壳身，壳面有一圈圈柔和的螺旋棱和细细的砖红色条纹、几粒小斑点；壳口朝向右侧，里面透出一点点珍珠光泽，壳口里安静地卧着一颗圆润的小珍珠；壳尖微微翘起，底部贴着两三粒小沙粒和一小片浅绿海藻点缀；壳面有细淡的高光与彩铅排线。只画这枚贝壳。',
  },
  {
    id: 'button',
    name: '纽扣',
    rarity: 'R',
    pad: 0.085,
    prompt: '一枚圆圆的复古小纽扣：暖蜂蜜色木质纽扣，外圈有一道厚厚的小圆边和一圈细密的放射刻纹，正面中央四个小孔用砖红色棉线缝了一个小小的星形（交叉针脚），线头在边上打了个小蝴蝶结并垂下两小截线尾；纽扣面上有淡淡的木纹和磨得发亮的光泽，边缘有一点小磕痕；旁边还靠着一枚更小的浅绿色小纽扣作为陪衬。只画这两枚纽扣和那一小截线。',
  },
  {
    id: 'feather',
    name: '羽毛',
    rarity: 'R',
    pad: 0.07,
    prompt: '一根轻盈蓬松的小羽毛：羽毛微微弯成柔和的弧线，羽轴是深棕细线，羽片从奶油白过渡到暖杏色与砖红色羽尖，中段有一小段淡青绿和蜂蜜黄的色带；羽枝根根分明、边缘有细小的绒毛缺口和翘起的羽丝，羽根处有一小簇蓬松的绒羽；羽毛旁散着两三颗极小的金色星点；整体用轻柔水彩晕染加彩铅细线。只画这根羽毛和几颗小星点。',
  },
  {
    id: 'pebble',
    name: '小石子',
    rarity: 'R',
    pad: 0.085,
    prompt: '一颗圆润的小石子：暖灰蓝与米色相间的鹅卵石，表面光滑，带几粒浅色小斑点和一条细细的奶油色石纹；石子正面用颜料画着小小的闭眼睡脸和一团淡砖红腮红，看起来很乖；旁边依偎着一颗更小的暖黄色石子，石缝里夹着一小片嫩绿的小叶子；石子底下有极浅的阴影（在主体轮廓内），表面点一点柔和的高光。只画这两颗小石子和小叶子。',
  },
  {
    id: 'candy_wrap',
    name: '糖纸',
    rarity: 'R',
    pad: 0.075,
    prompt: '一颗包着糖纸的小糖果：一颗圆滚滚的蜂蜜色硬糖，包在半透明的蜜桃粉与奶油色糖纸里，糖纸两端拧成小蝴蝶结一样的褶边；糖纸上印着细小的砖红色星星、圆点和弯弯细线（没有字），糖纸有半透明的褶皱、亮亮的反光和揉皱的细边；糖果旁边有一小片展开的糖纸角落，露出一点金黄的糖身和细闪；整体暖甜、亮晶晶但不过分发亮。只画这颗糖和糖纸。',
  },
  {
    id: 'dried_flower',
    name: '干花',
    rarity: 'R',
    pad: 0.075,
    prompt: '一小束压干的干花：几枝细细的暖棕色花茎，顶端是三五朵米白、蜂蜜黄和浅杏色的小花，花瓣薄而微卷、像被压进本子里；中间夹着两枝淡蓝色的小碎花和几片浅鼠尾草绿的小叶，花茎靠下处用一小段砖红色细丝带系成小蝴蝶结；花束顶端斜向一侧，纸感干花边缘有点脆脆的皱褶；整体带旧纸暖调。只画这一小束干花。',
  },
  {
    id: 'ticket',
    name: '车票',
    rarity: 'R',
    pad: 0.07,
    prompt: '一张小巧的复古车票：奶油色厚纸票，圆角，四周有一圈砖红色细线花边，一侧有一排小圆齿孔和一段带虚线的可撕副券；票面中央画着一列小小的砖红色蒸汽小火车穿过浅绿小山坡和淡蓝云朵，旁边有一颗金色小星和一道浅浅弧形邮戳线；票面另一侧有弯曲的装饰线和小叶子纹样（只作花纹，没有任何文字、数字或字母）；车票一角打了一个小星星形状的孔，纸面有轻微折痕和旧纸颗粒。只画这一张车票。',
  },
  {
    id: 'map_scrap',
    name: '地图碎片',
    rarity: 'R',
    pad: 0.075,
    prompt: '一小片手绘地图碎片：撕下来的不规则暖米色旧纸，边缘毛糙、带一点卷角，纸面有一条浅浅的折痕；上面用淡蓝水彩画着一圈圈海面和几道水波，一块浅绿色小岛，岛上有两棵小树和一座小房子，一条砖红色虚线小路弯弯地通向一颗红色小星星标记；角落画着一个没有字母的装饰小罗盘（只有金色圆环、指针和小星），外加几枚浅浅的金色小点；没有文字、数字、字母或地名。只画这一片地图纸。',
  },
  {
    id: 'bell',
    name: '小铃铛',
    rarity: 'R',
    pad: 0.075,
    prompt: '一只小小的黄铜手铃：圆鼓鼓的小铃身，暖金色，铃口微张露出一颗小圆铃舌，铃身正面浅浅刻着一颗小星星和小叶纹，表面有柔和的黄铜高光和小小做旧斑点；铃顶有一个叶子形的小环，系着一条浅鼠尾草绿的细丝带，打成小蝴蝶结、两条带尾自然垂下；铃身轻轻歪着，旁边有两颗小金色闪光点。只画这只小铃铛和丝带。',
  },
  {
    id: 'cap',
    name: '瓶盖',
    rarity: 'R',
    pad: 0.085,
    prompt: '一枚暖色调的皇冠瓶盖：砖红色的小瓶盖，边缘是一圈均匀的波浪形压褶，盖面中央印着一颗奶油色小星星（星星上有一对闭眼睡脸和淡腮红），旁边有两道浅黄色小波浪；盖面有轻微的凹痕和几道柔和高光，边缘露出一点点银灰金属色；旁边还叠着半枚浅鼠尾草绿色小瓶盖，只露出弧形边；底下有极小一抹暖棕阴影（在主体内）。只画这几枚瓶盖。',
  },
  {
    id: 'clothespin',
    name: '小木夹',
    rarity: 'R',
    pad: 0.06,
    prompt: '一只可爱的小木夹夹着一张横向的小纸签：蜂蜜色的小木晾衣夹斜斜地夹在一张横放的奶油色小纸签右上方，两片圆头木片被中间一圈黄铜弹簧夹住，木头上有细淡的木纹、圆润的倒角和小小的磨痕；纸签上只画一株刚冒芽的小绿苗和两颗小点（没有字），纸签边角微微翘起、带一点纸纹；木夹上端系着一小截麻绳圈，木片侧面还烙了一颗很小的小叶子；构图横向舒展，木夹和纸签都完整可见；整体暖木色、干净利落。只画这只木夹和它夹着的小纸签。',
  },
  {
    id: 'sticker',
    name: '贴纸',
    rarity: 'R',
    pad: 0.085,
    prompt: '一张正在被揭起的小贴纸：椭圆形奶油白纸底贴纸，边缘有一圈圆润的模切纸边，贴纸外面带一点卷起的纸角；贴纸图案是一颗圆滚滚的蜂蜜黄色小太阳，有眯眼笑的小脸和淡砖红腮红，周围一圈砖红色短光芒，旁边还有一颗小小的浅绿叶子；贴纸右侧从纸底上轻轻揭起一卷，露出下面素净的奶油色离型纸角；整个画面像一枚刚撕下来的小手账贴纸，纸面有细淡纤维感和柔和高光。只画这一枚贴纸。',
  },
];

const BY_ID = new Map(ITEMS.map((it) => [it.id, it]));

function selectItems(onlyArg) {
  if (!onlyArg) return ITEMS.slice();
  const tokens = onlyArg.split(',').map((s) => s.trim()).filter(Boolean);
  if (!tokens.length) throw new Error('--only 为空');
  const picked = new Set();
  for (const t of tokens) {
    if (t === 'all' || t === 'b') { ITEMS.forEach((it) => picked.add(it.id)); continue; }
    if (BY_ID.has(t)) { picked.add(t); continue; }
    throw new Error(`未知的 --only 项：${t}（可用：${ITEMS.map((x) => x.id).join(' / ')} / all）`);
  }
  return ITEMS.filter((it) => picked.has(it.id));
}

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

function imageMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function runPython(args) {
  const r = spawnSync(PY, args, { encoding: 'utf8', timeout: 240000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, maxBuffer: 8 * 1024 * 1024 });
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

function describe(it, info) {
  const a = info.alpha_pct || {};
  return `${it.id}.png ${info.w}x${info.h} ${info.mode} ${(info.bytes / 1024).toFixed(1)}KB | 透明 ${a.transparent}% / 半透明 ${a.semi}% / 不透明 ${a.opaque}% | 四角=${(info.corners || []).join(',')} | 残余品红=${info.magenta_left} | 主体 ${info.content_pct ? info.content_pct.w + '%x' + info.content_pct.h + '%' : '?'} | 量化=${info.quant_colors ?? '无'}`;
}

function validate(it, info) {
  const problems = [];
  if (!info.rgba) problems.push('不是 RGBA');
  if (info.w !== OUT_SIZE || info.h !== OUT_SIZE) problems.push(`尺寸 ${info.w}x${info.h} ≠ 512x512`);
  if ((info.corners || []).some((c) => c !== 0)) problems.push('四角不是全透明');
  if ((info.alpha_pct?.transparent ?? 100) < 20) problems.push('透明区域过少（alpha 可能不真）');
  if ((info.magenta_left ?? 999) > 20) problems.push(`可见区残留品红 ${info.magenta_left}`);
  if (info.bytes < MIN_BYTES) problems.push(`过小 ${(info.bytes / 1024).toFixed(1)}KB < 20KB`);
  if (info.bytes > MAX_BYTES + 2000) problems.push(`过大 ${(info.bytes / 1024).toFixed(1)}KB > 120KB`);
  if (!info.bbox) problems.push('没有可见主体');
  else {
    const cp = info.content_pct || {};
    if ((cp.w ?? 0) < 45 || (cp.h ?? 0) < 45) problems.push(`主体太小 ${cp.w}%x${cp.h}%`);
    if ((cp.w ?? 0) > 99 || (cp.h ?? 0) > 99) problems.push(`主体贴边 ${cp.w}%x${cp.h}%`);
  }
  return problems;
}

function cutOne(it) {
  const rawPath = join(rawDir, it.id + '.jpg');
  const outPath = join(outDir, 'charm-' + it.id + '.png');
  const lines = runPython([cutScript, rawPath, outPath, String(OUT_SIZE), String(it.pad), '--max-bytes', String(MAX_BYTES)]).trim().split('\n').filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}

async function generateRaw(it, key, refDataUri, attempt) {
  // 第 2 次起在末尾加一句强调（避免每次都撞同一个坑）
  const tail = attempt >= 2 ? '\n\n再次强调：整张图的背景必须是从中心到四角完全均匀的纯品红 #FF00FF 平涂，主体单独居中，不要任何文字/字母/数字/边框/白边/投影。' : '';
  const body = {
    model: MODEL,
    prompt: STYLE + '\n\n主体：' + it.prompt + tail,
    size: GEN_SIZE,
    response_format: 'url',
    watermark: false,
  };
  if (refDataUri) body.image = refDataUri;
  let lastErr = null;
  for (let a = 1; a <= 3; a++) {
    try {
      const r = await fetch(BASE + '/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
      const text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + scrub(text).replace(/\s+/g, ' ').slice(0, 220));
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new Error('返回不是 JSON：' + scrub(text).slice(0, 120)); }
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('没有返回图片 URL');
      const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!img.ok) throw new Error('下载图片 HTTP ' + img.status);
      const buf = Buffer.from(await img.arrayBuffer());
      const magic = imageMagic(buf);
      if (!magic || buf.length < 8 * 1024) throw new Error('返回的图片无效（' + buf.length + ' bytes）');
      const rawPath = join(rawDir, it.id + '.jpg');
      await writeFile(rawPath, buf);
      return rawPath;
    } catch (e) {
      lastErr = e;
      const msg = scrub(e && e.message ? e.message : e);
      if (a < 3) {
        const wait = 2500 * a;
        console.log(`  … ${it.id} 请求第 ${a}/3 次失败：${msg}，${wait / 1000}s 后重试`);
        await sleep(wait);
      }
    }
  }
  throw new Error('生成失败：' + scrub(lastErr && lastErr.message ? lastErr.message : lastErr));
}

async function processItem(it, ctx) {
  const pngPath = join(outDir, 'charm-' + it.id + '.png');
  let rawPath = join(rawDir, it.id + '.jpg');
  const force = ctx.force;
  const rawOnly = ctx.rawOnly;
  const cutOnly = ctx.cutOnly;

  if (cutOnly) {
    if (!existsSync(rawPath)) throw new Error('缺少 raw 原图，无法 --cut-only');
  } else if (force || !existsSync(rawPath)) {
    rawPath = await generateRaw(it, ctx.key, ctx.refDataUri, 1);
    console.log(`  ✓ ${it.id} 原图 1024 已存 raw-charms-b/${it.id}.jpg (${((await stat(rawPath)).size / 1024).toFixed(0)}KB)`);
  } else {
    console.log(`  · ${it.id} 已有原图，复用（--force 可重生成）`);
  }
  if (rawOnly) return { id: it.id, rawOnly: true };

  let info = null;
  let problems = [];
  if (!force && !cutOnly && existsSync(pngPath)) {
    info = inspectPng(pngPath);
    problems = validate(it, info);
    if (!problems.length) {
      console.log(`  · ${it.id}.png 已存在且通过验收，跳过`);
      return { id: it.id, info, reused: true };
    }
    console.log(`  · ${it.id}.png 已存在但未通过（${problems.join('；')}），重抠`);
  }
  info = cutOne(it);
  problems = validate(it, info);
  if (problems.length) throw new Error(`${it.id} 抠图验收未通过：${problems.join('；')} | ${JSON.stringify(info)}`);
  console.log(`  ✓ ${it.id} ${describe(it, info)}`);
  return { id: it.id, info };
}

async function cmdCheck(selected) {
  let ok = true;
  let total = 0;
  const rows = [];
  for (const it of selected) {
    const p = join(outDir, 'charm-' + it.id + '.png');
    if (!existsSync(p)) {
      console.log(`  ✗ ${it.id}.png 缺失`);
      rows.push({ id: it.id, name: it.name, rarity: it.rarity, error: 'missing' });
      ok = false;
      continue;
    }
    const info = inspectPng(p);
    total += info.bytes;
    const problems = validate(it, info);
    rows.push({ id: it.id, name: it.name, rarity: it.rarity, ...info, problems });
    console.log(`  ${problems.length ? '✗' : '✓'} ${describe(it, info)}${problems.length ? '  → ' + problems.join('；') : ''}`);
    if (problems.length) ok = false;
  }
  console.log('─'.repeat(60));
  console.log(`小物贴片 ${selected.length} 张：${ok ? '全部通过' : '存在问题'}｜总计 ${(total / 1024).toFixed(1)}KB`);
  return { ok, total, rows };
}

async function writePrompts() {
  const lines = [];
  lines.push('# V5 小生灵插画 B —— 4 SR + 16 R（小物贴片）');
  lines.push('');
  lines.push('> 生成脚本：`design/travel-v5/gen-charms-b.mjs`；抠图：`design/travel-v5/cutout-charms-b.py`；');
  lines.push('> 原图：`design/travel-v5/raw-charms-b/<id>.jpg`（1024×1024，Seedream `doubao-seedream-5-0-pro-260628`，纯品红底）；');
  lines.push('> 成品：`assets/travel/v5/charm-<id>.png`（512×512 RGBA 真透明，四周透明边、四角 alpha=0，20–120KB）。');
  lines.push('');
  lines.push('## 统一风格块（每条 prompt 的前置，脚本自动拼接）');
  lines.push('');
  lines.push('```text');
  lines.push(STYLE);
  lines.push('```');
  lines.push('');
  lines.push('## 生成约束');
  lines.push('');
  lines.push('- 风格：暖色水彩＋彩铅、深棕细描边、奶油/赭石/砖红/蜂蜜黄/鼠尾草绿，与 `assets/travel/room.jpg`、`yard.jpg` 同世界；2D 平涂绘本感。');
  lines.push('- 纯品红 `#FF00FF` 平涂底 → `cutout-charms-b.py` 按 `min(R,B)-G` 软 alpha + 反预乘去粉边；不纯就报错，不硬抠。');
  lines.push('- 512×512 RGBA；四角透明；主体居中、留透明边；无文字/字母/数字/边框/水印；无地面/投影/白边。');
  lines.push('- 超 118000 字节时只量化 RGB（保留 256 级 alpha 与半透明边），保证 20–120KB。');
  lines.push('- SR `pad≈0.05–0.055`（主体略大、更精致），R `pad≈0.06–0.085`（小巧、同视觉体量）。');
  lines.push('');
  lines.push('## 清单与逐条 prompt');
  lines.push('');
  for (const it of ITEMS) {
    lines.push(`### ${it.id} · ${it.name}（${it.rarity}）`);
    lines.push('');
    lines.push(`- 文件：\`assets/travel/v5/charm-${it.id}.png\`；画布 512×512；pad ${it.pad}`);
    lines.push('');
    lines.push('```text');
    lines.push('主体：' + it.prompt);
    lines.push('```');
    lines.push('');
  }
  await writeFile(mdPath, lines.join('\n') + '\n', 'utf8');
  console.log(`已写 ${mdPath}`);
}

async function main() {
  if (hasFlag('help') || hasFlag('h')) {
    console.log('用法：node design/travel-v5/gen-charms-b.mjs [--only id,id|all] [--force] [--raw-only] [--cut-only] [--check] [--prompts] [--report] [--concurrency 4]');
    return;
  }
  const selected = selectItems(optOf('only', ''));
  await mkdir(outDir, { recursive: true });

  if (hasFlag('prompts')) { await writePrompts(); if (argv.length === 1 || argv.every((a) => a === '--prompts')) return; }

  if (hasFlag('check')) {
    const res = await cmdCheck(selected);
    if (hasFlag('report')) {
      await writeFile(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), total: res.total, ok: res.ok, rows: res.rows }, null, 2) + '\n', 'utf8');
      console.log(`已写 ${reportPath}`);
    }
    if (!res.ok) process.exitCode = 1;
    return;
  }

  await mkdir(rawDir, { recursive: true });
  const force = hasFlag('force');
  const rawOnly = hasFlag('raw-only');
  const cutOnly = hasFlag('cut-only');

  let key = '';
  let refDataUri = '';
  const refPath = optOf('raw-ref', '');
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
    if (refPath && existsSync(refPath)) {
      const buf = await readFile(refPath);
      const ext = refPath.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
      refDataUri = 'data:image/' + ext + ';base64,' + buf.toString('base64');
    }
  }

  const ctx = { key, force, rawOnly, cutOnly, refDataUri };
  const conc = Math.max(1, Math.min(6, parseInt(optOf('concurrency', '4'), 10) || 4));
  const results = new Array(selected.length).fill(null);
  let next = 0;
  const failed = [];
  let done = 0;

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= selected.length) return;
      const it = selected[i];
      try {
        results[i] = await processItem(it, ctx);
        done++;
      } catch (e) {
        const msg = scrub(e && e.message ? e.message : e);
        failed.push(it.id + ': ' + msg);
        console.error(`  ✗ ${it.id} 失败：${msg}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(conc, selected.length) }, () => worker()));

  console.log('─'.repeat(60));
  console.log(`本次完成 ${done}/${selected.length}，失败 ${failed.length}`);
  if (failed.length) {
    console.log('失败项：\n  ' + failed.join('\n  '));
    process.exitCode = 1;
  }
  if (rawOnly) return;

  const res = await cmdCheck(selected);
  await writeFile(reportPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    model: MODEL,
    note: 'assets/travel/v5/charm-<id>.png — 4 SR + 16 R, 512x512 RGBA transparent',
    rows: res.rows,
    failed,
  }, null, 2) + '\n', 'utf8');
  if (!res.ok || failed.length) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error('✗ ' + scrub(e && e.stack ? e.stack : e));
  process.exitCode = 1;
}
