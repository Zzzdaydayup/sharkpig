/**
 * 旧导演与路由/开关之间的桥接层（R2/T21）。
 *
 * 为什么单独一个文件：`lib/director.js` 有 450 行架构棘轮（涨了要拆，不许抬阈值）。
 * 这两个函数只做"壳/接线"，不碰编排逻辑，拆出来让 director 保持可读。
 *
 * 语义：运行时（新渲染器）接管后，旧导演静音；路由层仍然需要"演出许可"这个业务信号，
 * 否则 /feed、/click 会因为 accepted:false 回滚库存/奖励。桥接层只回许可，不产生效果。
 */

/**
 * 路由层的旧导演壳：运行时开启时只回"演出许可"，不产生任何效果。
 * `/feed`、`/click` 用 request().accepted 决定业务是否继续（喂食失败要退库存）；
 * 静音后真导演会拒绝，这里让数值/委托照常走，画面交给新渲染器（R4 再迁路由）。
 */
export function createRouteDirector(director, runtimeOn) {
  return {
    request(intent) {
      if (runtimeOn()) return { accepted: true, reason: 'runtime' };
      return director.request(intent);
    },
    stop: (opts) => director.stop(opts),
    snapshot: () => director.snapshot(),
  };
}

/**
 * 把 runtime 开关接到旧导演上：开启 → onTakeover() + stop({all:true}) 交棒；
 * 关闭 → 旧导演重新 start()。返回退订函数，交给宿主 cleanup。
 */
export function wireRuntimeSwitch(runtime, director, onTakeover = () => {}) {
  return runtime.onEnabledChange((on) => {
    if (on) { onTakeover(); director.stop({ all: true }); }
    else director.start();
  });
}
