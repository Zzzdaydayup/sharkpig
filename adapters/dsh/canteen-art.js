/**
 * 猪猪食堂 V4 插画路由（从 routes.js 拆出，保持路由棘轮不涨）。
 * 只服务 assets/canteen 下的三段白名单：底图 / 厨师猪 5 表情 / 备用食材贴纸；不接受任意路径。
 * 食材主视觉是旧 /pic/<key>.png，不走这里。
 */
import { readFile } from 'node:fs/promises';

const EXT_MIME = { jpg: 'image/jpeg', webp: 'image/webp' };

export async function handleCanteenArtRoute(req, res, rest, json) {
  if (!rest.startsWith('/canteen/art/') || req.method !== 'GET') return false;
  let name = '';
  try { name = decodeURIComponent(rest.slice('/canteen/art/'.length)); } catch { name = ''; }
  if (!/^(?:bg-dusk\.jpg|food\/(?:snack|drink)\.[a-z]+\.jpg|chef\/(?:ok|faint|hungry|thirsty|full)\.webp)$/.test(name)) {
    json(res, 404, { ok: false, error: 'not found' });
    return true;
  }
  try {
    const buf = await readFile(new URL('../../assets/canteen/' + name, import.meta.url));
    const ext = name.slice(name.lastIndexOf('.') + 1);
    res.statusCode = 200;
    res.setHeader('content-type', EXT_MIME[ext] || 'application/octet-stream');
    res.setHeader('cache-control', 'public, max-age=86400');
    res.end(buf);
  } catch {
    json(res, 404, { ok: false, error: 'not found' });
  }
  return true;
}
