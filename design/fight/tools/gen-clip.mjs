#!/usr/bin/env node
/**
 * gen-clip.mjs —— 火山方舟 Seedance 2.5 文生/图生视频，产出「绿幕 + 固定机位」的角色动作母片。
 *
 *   node gen-clip.mjs --kind block --ref design/fight/ref/idle.png ^
 *        --out design/fight/ref/gen/block.mp4 [--duration 5] [--prompt "..."] ^
 *        [--first-frame f.png] [--last-frame l.png]
 *
 * 设计要点（都是踩过坑之后定下来的）：
 *   1) 「角色一致性 + 绿幕 + 固定机位」是写死的前缀，--prompt 只描述动作。
 *      让调用方每次重写整段提示词，迟早会漏掉某一条约束（漏一次就白花一次钱）。
 *   2) 默认必须带参考图（--ref，role=reference_image）。不带参考图纯文生，
 *      出来的猪和仓库里的角色对不上（帽子里那圈牙、灰色头套、腮红都不对）。
 *   3) key 只从文件/环境变量读，不打印、不写盘、不进日志。
 *
 * 参数：
 *   --kind <name>       动作预设（walk|block|hit|attack|break|faint|idle），决定默认动作描述
 *   --out <file>        输出 mp4 路径（必填）
 *   --ref <png>         角色参考图（role=reference_image）
 *   --first-frame <png> 首帧锚定（role=first_frame）—— 此模式下 --ratio 会被自动忽略
 *   --last-frame <png>  末帧锚定（role=last_frame）—— 必须同时给 --first-frame
 *   --prompt "..."      动作描述（覆盖 --kind 的预设；前缀仍然自动加）
 *   --duration <s>      时长，默认 5（实测 4/5/6/8/10/12/20 都被接受，3 被拒）
 *   --ratio <r>         画幅，默认 16:9；用 first/last frame 时不发这个字段
 *   --resolution <r>    默认 720p（480p / 1080p 实测都被接受）
 *   --model <id>        默认 doubao-seedance-2-5-260628
 *   --seed <n>          透传 seed（服务端不支持时会忽略）
 *   --key-file <path>   默认 D:\pet\.ark-image-key，其次 ~/.ark-image-key，其次 $ARK_API_KEY
 *   --poll <s>          轮询间隔，默认 5
 *   --timeout <s>       等任务上限，默认 900
 *   --retries <n>       提交阶段的瞬时错误重试次数，默认 2
 *   --no-audio          默认就关，保留参数只为显式
 *
 * 输出：mp4 + 同名 .json（task id / 参数 / 耗时 / 字节数），便于复盘和复现。
 * 退出码：0 成功；1 参数/环境错误；3 API 拒绝；4 任务失败；5 超时。
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// ---------------------------------------------------------------- 常量

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = 'doubao-seedance-2-5-260628';

/** 写死的风格 / 一致性前缀。--prompt 只描述动作，其余一律由这里保证。 */
const STYLE_PREFIX = [
  '【角色一致性·最高优先级】画面里的角色必须与参考图是同一只：圆滚滚的粉色小胖猪，戴灰色鲨鱼连帽头套——',
  '头套正面一圈白色三角锯齿牙、头顶有小圆眼和背鳍、两侧有胸鳍；粉色圆脸、两团腮红、小圆鼻、短手短脚、小尾巴；',
  '2D 平面卡通插画，平涂色块 + 深色描边，赛璐璐上色，扁平无光影；不要写实、不要 3D、不要毛绒质感、不要换色、不要改变体型比例、不要增加或减少配件。',
  '【头套·硬约束】鲨鱼头套是纯灰色布料，头套上没有任何眼睛、鼻孔、圆点、斑点或花纹，只有正面一圈锯齿状牙齿；整只角色只有中间那一张脸有眼睛和鼻子。',
  '【画风·硬约束】严格照参考图：平涂色块 + 粗深色描边 + 低饱和粉灰色调；不要渐变、不要高光、不要投影、不要体积感；除了腮红之外不要任何特效。',
  '【画面】只有这一只角色，全身完整入画、水平居中；从头到尾角色的大小和位置保持一致。',
  '【背景】纯绿色 #00FF00 绿幕，纯色均匀；无阴影、无渐变、无地面、无其他物体、无文字、无边框、无光效、无粒子特效。',
  '【不要】不要汗滴、汗珠、眼泪、表情符号、速度线、拟声字、边框、水印、字幕、星星、闪光。',
  '【镜头】完全固定机位，不推近、不拉远、不平移、不旋转、不缩放。',
  '【动作】只改动作，其余一律不动：',
].join('');

/** --kind 的默认动作描述（可以用 --prompt 覆盖）。 */
const KINDS = {
  idle: '原地待机：身体随呼吸轻微起伏，偶尔眨眼，四肢保持站立不动。',
  walk: '原地踏步式的走路循环：左右脚交替抬起落下，身体微微左右摇摆，两只短手自然前后摆动，头套几乎不晃。',
  block: '双臂交叉护在胸前，缩起脖子，身体微微前倾下蹲、重心压低的防守姿态，保持这个姿势不动。',
  hit: '被正面打中：身体猛地向后仰、脑袋后甩，双臂向后张开，然后迅速回弹站稳，表情吃痛。',
  attack: '正面出拳：先向后收拳蓄力，再一口气把右前肢向前打出直拳，身体随之前倾，打完收回原位。',
  break: '防御被破防：交叉的双臂被从中间撞开、整个人向后踉跄退半步，帽子被震得晃一下，随后喘气恢复。',
  faint: '侧躺倒在地上昏迷不醒，双眼紧闭、四肢松软摊开，只有肚子随呼吸轻微起伏。',
};

// ---------------------------------------------------------------- CLI

const argv = process.argv.slice(2);
const arg = (name, def = undefined) => {
  const i = argv.indexOf(name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const num = (name, def) => {
  const v = arg(name);
  if (v === undefined || v === true) return def;
  const n = Number(v);
  if (!Number.isFinite(n)) die(`--${name} 不是数字: ${v}`);
  return n;
};
const die = (msg, code = 1) => { console.error('ERROR ' + msg); process.exit(code); };
const log = (...a) => console.error(...a);

const OUT = arg('--out');
if (!OUT || OUT === true) die('缺少 --out <file.mp4>');
const KIND = String(arg('--kind', 'custom'));
const DURATION = num('--duration', 5);
const RATIO = String(arg('--ratio', '16:9'));
const RESOLUTION = String(arg('--resolution', '720p'));
const MODEL = String(arg('--model', DEFAULT_MODEL));
const SEED = arg('--seed') === undefined ? undefined : num('--seed', undefined);
const POLL = num('--poll', 5);
const TIMEOUT = num('--timeout', 900);
const RETRIES = num('--retries', 2);

const ACTION = (() => {
  const p = arg('--prompt');
  if (p && p !== true) return String(p);
  if (KINDS[KIND]) return KINDS[KIND];
  die(`--kind ${KIND} 没有预设动作描述，请用 --prompt 显式给一句动作`);
})();

const PROMPT = STYLE_PREFIX + ACTION;

// ---------------------------------------------------------------- key

function readKey() {
  const env = (process.env.ARK_API_KEY || '').trim();
  if (env) return { key: env, from: 'env ARK_API_KEY' };
  const files = [];
  const explicit = arg('--key-file');
  if (explicit && explicit !== true) files.push(String(explicit));
  files.push('D:/pet/.ark-image-key', path.join(os.homedir(), '.ark-image-key'));
  for (const f of files) {
    try {
      const k = fs.readFileSync(f, 'utf8').trim();
      if (k) return { key: k, from: f };
    } catch { /* 下一个 */ }
  }
  die('读不到 ARK key：设置 ARK_API_KEY，或把 key 放到 D:\\pet\\.ark-image-key');
}

const { key: KEY, from: KEY_FROM } = readKey();

// ---------------------------------------------------------------- 图片 → data URL

const MIME = (f) => (/\.jpe?g$/i.test(f) ? 'image/jpeg' : /\.webp$/i.test(f) ? 'image/webp' : 'image/png');

function imagePart(file, role) {
  if (!fs.existsSync(file)) die(`参考图不存在: ${file}`);
  const buf = fs.readFileSync(file);
  const b64 = buf.toString('base64');
  return {
    type: 'image_url',
    image_url: { url: `data:${MIME(file)};base64,${b64}` },
    role,
    _debug: { file, bytes: buf.length, b64Chars: b64.length },
  };
}

const content = [{ type: 'text', text: PROMPT }];
const images = [];
for (const [flagName, role] of [['--ref', 'reference_image'], ['--first-frame', 'first_frame'], ['--last-frame', 'last_frame']]) {
  const v = arg(flagName);
  if (v && v !== true) { const part = imagePart(String(v), role); images.push(part); content.push(part); }
}
if (!images.length) log('⚠ 没有参考图：纯文生视频，角色大概率对不上 ref/idle.png');

const hasFirst = images.some((p) => p.role === 'first_frame');
const hasLast = images.some((p) => p.role === 'last_frame');
const hasRef = images.some((p) => p.role === 'reference_image');
// 以下两条是 2026-12-13 实测出来的硬约束（服务端会 400，提前在本地拦掉，省一次提交）
if (hasRef && (hasFirst || hasLast)) {
  die('reference_image 不能和 first_frame / last_frame 混用（API: first/last frame content cannot be mixed with reference media content）');
}
if (hasLast && !hasFirst) {
  die('last_frame 必须配 first_frame 一起用（API: last frame image content cannot be mixed with ...）');
}

const body = {
  model: MODEL,
  content,
  duration: DURATION,
  resolution: RESOLUTION,
  watermark: false,
  generate_audio: false,
};
// 用首帧/尾帧时不能带 ratio：服务端按首帧图的比例输出（API: For first-frame or first-last-frame generation,
// the output ratio follows the first-frame image）。带 ratio 会直接 400。
if (hasFirst || hasLast) {
  log(`⚠ first/last frame 模式：已忽略 --ratio ${RATIO}（输出比例跟随首帧图）`);
} else {
  body.ratio = RATIO;
}
if (SEED !== undefined) body.seed = SEED;

// ---------------------------------------------------------------- HTTP

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(pathname, init = {}) {
  const r = await fetch(BASE + pathname, {
    ...init,
    headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = { _raw: text.slice(0, 1200) }; }
  return { ok: r.ok, status: r.status, json, text };
}

function errText(json) {
  const e = json?.error || json;
  return `code=${e?.code ?? '?'} type=${e?.type ?? '?'} msg=${(e?.message ?? JSON.stringify(json)).slice(0, 500)}`;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

async function createTask() {
  let last = null;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt) {
      const wait = Math.min(30, 3 * 2 ** (attempt - 1));
      log(`  提交失败（${last?.status}），${wait}s 后重试 ${attempt}/${RETRIES}`);
      await sleep(wait * 1000);
    }
    let res;
    try {
      res = await api('/contents/generations/tasks', { method: 'POST', body: JSON.stringify(body) });
    } catch (e) {
      last = { status: 'network', text: String(e?.message || e) };
      continue;
    }
    if (res.ok && res.json?.id) return res.json;
    last = { status: res.status, text: errText(res.json) };
    if (!RETRYABLE_STATUS.has(res.status)) die(`提交被拒 HTTP ${res.status}: ${last.text}`, 3);
  }
  die(`提交重试耗尽: ${last?.status} ${last?.text}`, 3);
}

// ---------------------------------------------------------------- 主流程

const t0 = Date.now();
log(`模型: ${MODEL}  kind=${KIND}  duration=${DURATION}s  ratio=${RATIO}  ${RESOLUTION}`);
log(`key 来源: ${KEY_FROM}（不打印内容）`);
for (const p of images) log(`参考图[${p.role}]: ${p._debug.file}  ${(p._debug.bytes / 1024).toFixed(0)} KB → base64 ${(p._debug.b64Chars / 1024).toFixed(0)} KB`);
log(`提示词: ${PROMPT.length} 字`);

const created = await createTask();
const taskId = created.id;
const createSeconds = Number(((Date.now() - t0) / 1000).toFixed(1));
log(`task: ${taskId}  (创建 ${createSeconds}s)`);

// Ctrl+C 时尽量把任务取消掉（DELETE 只在排队/未开始时可取消，running 会返回 409）
process.on('SIGINT', async () => {
  log(`\n收到 Ctrl+C，尝试取消 task ${taskId} …`);
  try {
    const r = await api(`/contents/generations/tasks/${taskId}`, { method: 'DELETE' });
    log(`  取消返回 HTTP ${r.status}（409 = 已经在跑，删不掉）`);
  } catch (e) { log('  取消失败: ' + String(e?.message || e).slice(0, 200)); }
  process.exit(130);
});

let task = null;
let polls = 0;
let failures = 0;
const deadline = Date.now() + TIMEOUT * 1000;
while (Date.now() < deadline) {
  await sleep(POLL * 1000);
  polls++;
  let r;
  try {
    r = await api(`/contents/generations/tasks/${taskId}`);
  } catch (e) {
    failures++;
    log(`  [${polls}] 轮询网络错误: ${String(e?.message || e).slice(0, 200)}`);
    continue;
  }
  if (!r.ok) {
    failures++;
    log(`  [${polls}] 轮询 HTTP ${r.status}: ${errText(r.json)}`);
    continue;
  }
  task = r.json;
  log(`  [${((Date.now() - t0) / 1000).toFixed(0)}s] ${task.status}`);
  if (task.status === 'succeeded') break;
  if (task.status === 'failed' || task.status === 'cancelled') {
    die(`任务 ${task.status}: ${errText(task)}`, 4);
  }
}

if (!task || task.status !== 'succeeded') die(`等待超时（${TIMEOUT}s，轮询 ${polls} 次）`, 5);

const videoUrl = task.content?.video_url || task.content?.url;
if (!videoUrl) die(`任务成功但没有 video_url: ${JSON.stringify(task).slice(0, 600)}`, 4);

const dlStart = Date.now();
const resp = await fetch(videoUrl);
if (!resp.ok) die(`下载失败 HTTP ${resp.status}`, 4);
const buf = Buffer.from(await resp.arrayBuffer());
await fsp.mkdir(path.dirname(path.resolve(OUT)), { recursive: true });
await fsp.writeFile(OUT, buf);

const meta = {
  kind: KIND,
  out: path.resolve(OUT),
  taskId,
  model: MODEL,
  prompt: PROMPT,
  action: ACTION,
  params: { ratio: RATIO, duration: DURATION, resolution: RESOLUTION, seed: SEED ?? null, watermark: false, generate_audio: false },
  referenceImages: images.map((p) => ({ role: p.role, file: p._debug.file, bytes: p._debug.bytes })),
  status: task.status,
  usage: task.usage ?? null,
  bytes: buf.length,
  polls,
  pollFailures: failures,
  createSeconds,
  totalSeconds: Number(((Date.now() - t0) / 1000).toFixed(1)),
  downloadSeconds: Number(((Date.now() - dlStart) / 1000).toFixed(1)),
  createdAt: new Date().toISOString(),
  // 只留 origin+path：视频地址是带签名和过期时间的临时 URL（含 AK/Signature 查询串），
  // 不要把签名写进仓库文件。
  videoUrl: videoUrl.split('?')[0],
};
await fsp.writeFile(OUT.replace(/\.mp4$/i, '') + '.json', JSON.stringify(meta, null, 2) + '\n', 'utf8');

log('');
log(`OK ${OUT}`);
log(`  task id : ${taskId}`);
log(`  总耗时  : ${meta.totalSeconds}s（轮询 ${polls} 次，失败 ${failures} 次；下载 ${meta.downloadSeconds}s）`);
log(`  体积    : ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
console.log(JSON.stringify({
  ok: true, out: path.resolve(OUT), taskId, seconds: meta.totalSeconds,
  bytes: buf.length, resolution: RESOLUTION, duration: DURATION, polls,
}));
