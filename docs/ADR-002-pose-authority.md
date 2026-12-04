# ADR-002：姿态与尺寸的单一权威（客户端只报事实）

- 状态：已接受（2026-12-05）
- 取代：P2a 的"客户端首次摆位 + 尊重非默认宿主 pose"、以及 2026-12-04 的"客户端检测 legacy scale 并自愈"（该方向已 revert）
- 相关：`docs/ADR-001-runtime-stack.md`、`docs/ROADMAP.md` T1–T7

## 1. 问题

尺寸回退连续出现四次。复盘后的真实链路：

1. `core/life.js` 的 `screen.scale` 默认是 `1`，而产品要的是 `420/640 = 0.65625`；
2. pose **不持久化**，每次宿主重启 `life` 重建 → 回到 `scale=1`；
3. 纠正它的唯一手段是"客户端首次摆位"，而摆位只在宿主 pose 恰好是 canonical 时触发；
4. 任何还在跑的旧页面（浏览器缓存的旧 bundle）都会把 `scale=1` 写回宿主；
5. 新客户端看到"非 canonical"就当成"用户摆过"，于是尊重它 → 变 1×。

2026-12-04 的"根治"方案是让客户端在 `scale != 0.65625` 时每 2 秒重发一次 0.656。
这等于**把 ADR-001 判死刑的第 2 条罪（屏幕既是输出又是输入）请回来**：客户端读宿主 pose
（= 屏幕现状）→ 反推意图 → 写回。它还会覆盖未来任何合法尺寸，并和旧页面形成互抢。

## 2. 决策

**尺寸是服务端配置，位置是服务端状态，客户端只上报事实。**

### 2.1 尺寸：只有一个来源

- 角色档案 `config/character.json` 增加：

  ```json
  "display": { "petWidth": 420 }
  ```

- 图集 `assets/pet/atlas/atlas.json` 的 `sourceSize[0]`（640）是源宽。
- `display.scale = petWidth / sourceWidth`，夹在 `0.5..2`；当前值 `0.65625`。
- `createLife({ screen })` 用它初始化 `screen.scale`；此后再也没有任何路径能改它。
- `pose/set` 事件**不再接受 `scale`**（传了也忽略）。`SCALE_MIN/MAX` 保留给未来的
  "设置里改宠物大小"（那会是一个服务端设置，不是客户端上报）。

### 2.2 位置：服务端状态 + 一次性摆位

- 存档新增 `settings.pose = { x, y, flip, v: 2 }`，只在用户拖拽或首次摆位后写入。
- 启动时：
  - `v === 2` 且数值合法 → `pose.settled = true`，直接用存档位置；
  - 否则 → `pose.settled = false`，位置用默认 `{x:0.5, y:0.92, flip:false}`。
- 客户端只在 `settled === false` 时计算一次右上角摆位并提交；宿主收到后落盘并把
  `settled` 置 true。之后客户端再也不会因为快照而写 pose。

### 2.3 写保护：旧 bundle 不能改尺寸

- 构建产物带 build id：`scripts/build-client.mjs` 在拼接前算 `sha256(parts)`，
  注入 `var SPG_BUILD='<id>'`，并写 `lib/client-build.json = { id, fileSha256, bytes, lines }`。
- 宿主启动时读 `lib/client-build.json`，并用 `sha256(lib/client.js)` 校验 `fileSha256`；
  不一致说明"产物过期"，`build.ok = false`（启动日志 + 快照里可见）。
- `POST /runtime/input { type:'pose', x, y, flip, build }`：
  - **永远接受** x/y/flip 写入（不因 build 缺失或过期而拒绝）；旧页面仍可拖拽，用户不被逼刷新；
  - `scale` 字段一律忽略，`life.screen.scale` 永远等于 `display.scale`（旧客户端发 1 也不生效）；
  - `build` 只用于诊断与客户端自检，不做写入门禁。
- 客户端拿到快照后比对 `SPG_BUILD` 与 `snap.build.id`：
  - 不一致 → 用 `sessionStorage` 保证只 `location.reload()` 一次（尽力换新，不打断用户）；
  - 已经 reload 过仍不一致 → 只 `console.warn` 一次，继续按快照渲染。尺寸由服务端保证，
    旧 bundle 也画不错，所以"不显示"比"显示"更糟。

### 2.4 快照契约（enabled 时新增字段，关闭时逐字节不变）

```json
{
  "ok": true, "enabled": true, "rev": 12, "serverNow": 0, "intent": {}, "features": [],
  "build": { "id": "9f2c…", "ok": true },
  "display": { "sourceWidth": 640, "sourceHeight": 360, "petWidth": 420, "scale": 0.65625 },
  "pose": { "x": 0.81, "y": 0.45, "scale": 0.65625, "flip": false, "settled": true },
  "atlas": { "base": "/sharkpig-games/runtime/atlas", "version": 1 }
}
```

关闭时仍然只返回 `{ ok:true, enabled:false, reason:'disabled' }`。

## 3. 被否掉的替代方案

| 方案 | 否掉原因 |
|---|---|
| 客户端检测 legacy scale 并每 2s 自愈 | 第二写者 + 屏幕当输入；会覆盖未来尺寸；和旧页面互抢 |
| 只在客户端把 1× 改成 0.656 | 宿主重启后、页面加载前仍是 1×；换客户端/换角色就失效 |
| 把 `scale` 写进用户存档并迁移 | 治不了"旧页面实时写 1×"；且存档迁移比"服务端常量"更脆 |
| 让用户强刷/开无痕 | 把交付缺陷转嫁给用户；SPEC-C6 明确禁止 |

## 4. 后果

- 好消息：尺寸在任何页面、任何重启、任何旧 bundle 下都恒定；客户端不再需要"猜"。
- 代价：`pose/set` 的契约变窄（不能改 scale）；但旧客户端（0.2.2 及之前）仍然可以拖拽，
  只是拖拽里带的 `scale` 被忽略——用户不需要刷新页面来"恢复"任何操作。
- 位置仍然可能被两个页面各写一次（最后一次赢），但不会改变尺寸，且落盘后重启保持。

## 5. 验证

- 单测：`createLife` 默认 scale = 传入 display.scale；`pose/set` 带 scale 不生效。
- 集成：快照三字段；无 build / 错 build → 409；正确 build → 200 + `settings.pose` 落盘；
  用同一份存档重建 runtime → `settled:true` 且位置不变。
- 客户端：`settled:false` 只摆一次；`settled:true` 不写；build 不匹配只 reload 一次。
- 真机：`scripts/probe-pixels.mjs` 断言渲染比例 = `display.scale`，连续三次冷启动一致。
