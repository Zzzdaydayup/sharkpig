/**
 * 敲键盘模式（bongo）的静态素材壳。
 *
 * 只读 `assets/bongo/`：两个脚本 + states/ 下 10 张白名单 WebP。文件路径固定，
 * 不接受任意路径 / 目录遍历；客户端 86-runtime-mount 用同源 <script> 动态装载。
 * `/bongo/controller.js` 则直接读客户端 part（桌面页也用它，不能把同一份源码复制两份）。
 */
import { readFile } from 'node:fs/promises';

const BONGO_SCRIPT_NAMES = new Set(['bongo.js', 'bongo-scene.js']);
const BONGO_IMAGES = new Set([
  'base-idle.webp', 'base-press-left.webp', 'base-press-center.webp', 'base-press-right.webp',
  'base-press-space.webp', 'arm.webp', 'eyes-open.webp', 'eyes-closed.webp',
  'mouse-left-glow.webp', 'mouse-right-glow.webp',
]);

export async function handleBongoRoute(req, res, rest, json) {
  if (req.method !== 'GET' || !rest.startsWith('/bongo/')) return false;
  let name = '';
  try { name = decodeURIComponent(rest.slice('/bongo/'.length)); } catch { return json(res, 404, { ok: false, error: 'not found' }), true; }
  if (name === 'controller.js') {
    try {
      const buf = await readFile(new URL('../../lib/client/parts/89b-bongo.js', import.meta.url));
      res.statusCode = 200;
      res.setHeader('content-type', 'text/javascript; charset=utf-8');
      res.setHeader('cache-control', 'no-cache');
      return res.end(buf), true;
    } catch {
      return json(res, 404, { ok: false, error: 'not found' }), true;
    }
  }
  let type = '';
  if (BONGO_SCRIPT_NAMES.has(name)) type = 'text/javascript; charset=utf-8';
  else if (name.startsWith('states/') && BONGO_IMAGES.has(name.slice(7))) type = 'image/webp';
  else return json(res, 404, { ok: false, error: 'not found' }), true;
  try {
    const buf = await readFile(new URL('../../assets/bongo/' + name, import.meta.url));
    res.statusCode = 200;
    res.setHeader('content-type', type);
    res.setHeader('cache-control', 'no-cache');
    return res.end(buf), true;
  } catch {
    return json(res, 404, { ok: false, error: 'not found' }), true;
  }
}
