#!/usr/bin/env node
/**
 * 独立宿主的命令行入口。
 *
 *   node standalone/host.mjs                       # http://127.0.0.1:8788
 *   PORT=9000 node standalone/host.mjs
 *   SHARKPIG_HOME=D:/tmp/spg PET_PACK_DIR=D:/pet/sharkpig-dsh-pet/pet node standalone/host.mjs
 *
 * 真正的装配在 create-host.mjs；这里只负责打印和收尾。
 */
import { createHost } from './create-host.mjs';

const port = Number(process.env.PORT || 8788);
const host = await createHost({ port, dataHome: process.env.SHARKPIG_HOME, quiet: false });

console.log(`[standalone] http://127.0.0.1:${host.port}`);
console.log(`[standalone] 数据目录 ${host.dataHome}`);
console.log(`[standalone] 角色包   ${host.packDir}`);
console.log(`[standalone] 插件已挂载：${host.routes.map((r) => r.path).join(', ') || '(没注册路由)'}`);
console.log('');
console.log(`  开发页  ${host.url}/`);
console.log(`  状态    ${host.url}/sharkpig-games/state`);
console.log(`  宠物    ${host.url}/dsh-pet-7340/_now`);
console.log('');

const shutdown = async () => {
  console.log('[standalone] 退出中…');
  await host.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
