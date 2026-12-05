/**
 * 旧 dsh-pet 的「走过去」采样器（R6-B 只保留回退路径）。
 *
 * 为什么单独一个文件：routes.js 有 1550 行架构棘轮；这里只是把
 * ease-out 采样 + 40ms 步进搬出路由，行为与原来逐行一致。
 *
 * 返回 true 表示被用户交互抢锁而中止（调用方负责退库存 + 停演出）。
 */
export async function walkPetAlong(pet, port, { sx, sy, tx, ty, walkDur }) {
  const steps = Math.max(10, Math.min(70, Math.round(walkDur / 40)));
  for (let i = 1; i <= steps; i += 1) {
    const u = i / steps;
    // smoothstep：先慢起步 → 加速 → 到位减速（ease-out 起步会像弹射）
    const p = u * u * (3 - 2 * u);
    const r = await pet.fetch(port, '/position', {
      body: { x: sx + (tx - sx) * p, y: sy + (ty - sy) * p, mode: 'line', duration: 50 },
      lock: true,
    });
    if (r && r.ok === false) return true;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return false;
}
