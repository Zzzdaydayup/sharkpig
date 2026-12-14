/**
 * 猪猪食堂 V4 插画路由（从 routes.js 拆出，保持路由棘轮不涨）。
 * 只服务 assets/canteen 下的两段白名单；不接受任意路径。
 */
import { readFile } from 'node:fs/promises';

export async function handleCanteenArtRoute(req, res, rest, json) {
  if (!rest.startsWith('/canteen/art/') || req.method !== 'GET') return false;
  let name = '';
  try { name = decodeURIComponent(rest.slice('/canteen/art/'.length)); } catch { name = ''; }
  if (!/^(?:bg-dusk\.jpg|food\/(?:snack|drink)\.[a-z]+\.jpg)$/.test(name)) {
    json(res, 404, { ok: false, error: 'not found' });
    return true;
  }
  try {
    const buf = await readFile(new URL('../../assets/canteen/' + name, import.meta.url));
    res.statusCode = 200;
    res.setHeader('content-type', 'image/jpeg');
    res.setHeader('cache-control', 'public, max-age=86400');
    res.end(buf);
  } catch {
    json(res, 404, { ok: false, error: 'not found' });
  }
  return true;
}
