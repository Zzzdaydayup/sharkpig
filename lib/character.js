/**
 * 角色档案：把「这只宠物叫什么、素材版本号、上游路由前缀、用哪些片段名」从代码里挪出来。
 *
 * 为什么要这一层：本插件是通用玩法（番茄钟/食堂/饭点转盘/心情姿态），
 * 它驱动的是**任意一个**符合 dsh-pet 契约的角色包。把「鲨猪」这种具体名字写死在
 * lib/index.js 里，别人装别的角色包就得改代码——那就没法上库给别人用。
 *
 * 取值顺序（后面的覆盖前面的）：
 *   1. 包内默认：config/character.json
 *   2. 用户覆盖：$DSH_HOME/dsh-pet-games/character.json（可选，改字段即可，不用碰代码）
 *   3. 环境变量：DSH_PET_ROUTE（只覆盖路由前缀，最常用）
 *
 * 这一层只读文件、不做业务判断，属于宿主层（lib/）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = join(HERE, '..');
const DEFAULT_FILE = join(PACKAGE_ROOT, 'config', 'character.json');

/** 默认图集目录（R4.5）：相对包根；没有/非法 display.atlas 时的唯一落点。 */
const DEFAULT_ATLAS = 'assets/pet/atlas';

/**
 * display.atlas 只接受「包内相对路径」：
 *   · 必须是字符串，去掉首尾空白后非空；
 *   · 不能含 `..`（防止 `../../` 跳出包根读到任意目录）；
 *   · 不能是绝对路径（盘符 `C:`、以 `/` 或 `\` 开头，含 UNC `\\server`）。
 * 其它一律回退 DEFAULT_ATLAS——配置写错不能让插件起不来，也不能变成任意文件读取。
 */
function isSafeAtlasPath(value) {
  if (typeof value !== 'string') return false;
  const path = value.trim();
  if (!path) return false;
  if (path.includes('..')) return false;
  if (/^[a-zA-Z]:/.test(path)) return false;          // Windows 盘符
  if (path.startsWith('/') || path.startsWith('\\')) return false;   // POSIX / UNC 绝对路径
  return true;
}

const FALLBACK = {
  name: '鲨猪',
  petId: '',
  route: '/dsh-pet-7340',
  assetVersion: 14,
  menuOwner: '🐷 鲨猪',
  // 尺寸只有一个来源（SPEC-C6 / ADR-002）：宠物显示宽度（CSS px），
  // 与图集 sourceSize[0] 一起算出 display.scale。非法值一律回落 420。
  // atlas 是角色 → 图集的注册表（R4.5）：相对包根，非法/缺失回落默认目录。
  display: { petWidth: 420, atlas: DEFAULT_ATLAS },
  ambient: { minMs: 180000, maxMs: 420000, pool: ['小动作-挠头'] },
  // 兜底也必须是完整池：线上插件目录里没有 config/character.json 时会走这里，
  // 只有一段的话就是"点一下永远是招手"（2026-12-03 用户报的现象）。
  clicks: ['点击回应-挥手', '点击回应-开心跃动', '点击回应-害羞', '点击回应-比心', '点击回应-歪头卖萌'],
  clips: {
    eat: '进食-快吃',
    directEat: '进食-张嘴接食',
    aftertaste: '吃什么-舔嘴回味-短',
    walk: '移动-赶路',
    guard: '番茄钟-站岗',
    idle: ['待机'],
  },
};

/** 读一个 JSON 文件；坏文件当不存在（宁可回退默认，也不要让插件起不来） */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function merge(base, patch) {
  if (!patch || typeof patch !== 'object') return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'clips' && v && typeof v === 'object') out.clips = { ...base.clips, ...v };
    else if (k === 'display' && v && typeof v === 'object') out.display = { ...(base.display || {}), ...v };
    else if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

/**
 * 解析当前生效的角色档案。
 *
 * @param {{ dshHome?: string, env?: Record<string, string|undefined> }} [opts]
 * @returns {{ name: string, petId: string, route: string, assetVersion: number, menuOwner: string,
 *            display: { petWidth: number, atlas: string },
 *            clips: { eat: string, directEat: string, aftertaste: string, walk: string, guard: string, idle: string[] },
 *            sources: string[] }}
 */
export function loadCharacter({ dshHome, env = process.env } = {}) {
  const sources = [];
  let out = { ...FALLBACK, clips: { ...FALLBACK.clips } };

  const packFile = DEFAULT_FILE;
  const pack = existsSync(packFile) ? readJson(packFile) : null;
  if (pack) { out = merge(out, pack); sources.push(packFile); }

  const home = dshHome || env.DSH_HOME || '';
  if (home) {
    const userFile = join(home, 'dsh-pet-games', 'character.json');
    const user = existsSync(userFile) ? readJson(userFile) : null;
    if (user) { out = merge(out, user); sources.push(userFile); }
  }

  if (env.DSH_PET_ROUTE) { out.route = String(env.DSH_PET_ROUTE); sources.push('env:DSH_PET_ROUTE'); }
  if (env.DSH_PET_NAME) { out.name = String(env.DSH_PET_NAME); sources.push('env:DSH_PET_NAME'); }

  // 归一化：路由必须有前导斜杠且不带尾斜杠
  let route = String(out.route || FALLBACK.route).trim();
  if (!route.startsWith('/')) route = '/' + route;
  route = route.replace(/\/+$/, '') || FALLBACK.route;
  out.route = route;
  out.assetVersion = Math.max(1, Math.round(Number(out.assetVersion) || FALLBACK.assetVersion));
  out.clips = { ...FALLBACK.clips, ...(out.clips || {}) };
  if (!Array.isArray(out.clips.idle) || out.clips.idle.length === 0) out.clips.idle = [...FALLBACK.clips.idle];
  // 环境演出池 / 点击回应池：空数组是合法的（表示"不要自主动作"），只有缺字段才回退默认
  if (!Array.isArray(out.clicks)) out.clicks = [...FALLBACK.clicks];
  if (!out.ambient || typeof out.ambient !== 'object') out.ambient = { ...FALLBACK.ambient };
  if (!Array.isArray(out.ambient.pool) || out.ambient.pool.length === 0) out.ambient.pool = [...FALLBACK.ambient.pool];
  out.ambient = {
    minMs: Math.max(5_000, Math.round(Number(out.ambient.minMs) || FALLBACK.ambient.minMs)),
    maxMs: Math.max(5_000, Math.round(Number(out.ambient.maxMs) || FALLBACK.ambient.maxMs)),
    pool: out.ambient.pool.filter((x) => typeof x === 'string'),
  };
  if (out.ambient.maxMs < out.ambient.minMs) out.ambient.maxMs = out.ambient.minMs;
  out.clicks = out.clicks.filter((x) => typeof x === 'string');
  // 显示宽度（SPEC-C6 / ADR-002）：只认正数；非数字/0/负数都回落默认，不抛错。
  // display.atlas（R4.5）：合法值原样保留；空串/含 `..`/绝对路径/非字符串一律回退默认。
  {
    const raw = out.display && typeof out.display === 'object' ? out.display : {};
    const petWidth = Number(raw.petWidth);
    out.display = {
      ...FALLBACK.display,
      petWidth: Number.isFinite(petWidth) && petWidth > 0 ? petWidth : FALLBACK.display.petWidth,
      atlas: isSafeAtlasPath(raw.atlas) ? raw.atlas.trim() : DEFAULT_ATLAS,
    };
  }
  out.sources = sources;
  return out;
}

let cached = null;

/** 进程内缓存（插件一次加载只读一次档案；测试可以用 resetCharacterCache 清掉） */
export function character() {
  if (!cached) cached = loadCharacter();
  return cached;
}

export function resetCharacterCache() {
  cached = null;
}
