# sharkpig

给 DSH 桌宠「鲨猪」做的小游戏套件：**番茄钟 + 猪猪食堂 + 旅行（鲨猪的慢日子） + 打鲨猪 + 敲键盘模式**。
专注赚食材，饭点转一次盘，慢慢集齐 12 种吃的；它自己出门旅行、写手账、逛小铺；回家会给你带明信片。

一个仓库就是完整项目：**插件代码 + 角色素材 + 一键安装脚本**。装完不需要构建、不需要下载 release。
默认使用自带的 Canvas2D 运行时 + 图集，**不需要安装 dsh-pet**；只有显式 `-WithDshPet` 才走旧回退渲染。

## 功能

- **番茄钟**：25–120 分钟（5 分钟一档），完成一轮必得 1 份食材（传说 2% / 史诗 12% / 稀有 30% / 普通 56%；连续 9 轮没出史诗+，第 10 轮必出史诗以上）。
- **猪猪食堂**：12 种食材、图鉴、3 合 1 合成、委托；每天 12:00 / 17:30 自动发饭票，饭点转盘转一次耗 1 张；饱食 / 水分每 15 分钟 −1。
- **旅行（V7.0）**：鲨猪自主出门，**24–84 小时出门 / 24–84 小时回家休息**（首趟 10–15 分钟后出发，20–40 分钟探路）。
  明信片册全 100 城收录、每趟 1–5 张卡；旅行手账每趟一页；三叶草小铺可买行粮、相机、提灯、护身符。
  **V7.0 把五页当游戏重做**：明信片册＝桌上摊开的实体旅行册 + 100 城世界集邮折页（新卡封套拆开/贴进册子/翻折）；
  扭蛋＝夜场「慢吞吞扭蛋剧场」电影级开蛋（投币→摇柄→落蛋→开壳、R/SR/SSR 分层演出 + 8 母题 + WebAudio + 可跳过/降级）；
  小生灵柜＝暖灯木柜展台（可横滑 64 只）；寄便当＝后厨木桌装盒→合盖→绑丝带→鸽邮差衔飞→邮戳→空饭盒回执；
  三叶草小铺＝院子里的条纹棚小铺 + 旧行囊（5 件商品真插画、选中吊牌、买/取三叶草飞行）；旅行手账＝可拖拽拼贴的实体手账
  （票根/卡片/线索撕纸/便签/回信，拼贴布局经 `/life/journal-collage` 持久化）；小邮筒＝原地信箱（不再等同院门去邮局）。
  拆包后翻到背面可直接给下一趟写信。邮筒提供「听一听」「尝一口」「看风景」三个可修改的开头，也能自己写叮嘱。
  下一次回来时，鲨猪会把回信贴在明信片背面。没有配置模型或模型在 2.5 秒内没写好时，保留本地回信。
  模型只接收旅途资料和识别出的主题，便签原文留在本地。
  世界层：旅行面板打开时页面桌宠退场（只有世界里的它）；away 屋内窗外不再出现猪；猪自由 roam/小跑/滑行/蹦跳 + 空地召唤；
  「出门啦」木牌可拖动（主页面与桌面浮窗，持久化/双击归位）。扭蛋 **64 只** = 旧 40 + 旅装季 24（SSR 16 / SR 24 / R 24；重复升 3 阶羁绊）；
  旧 8 SSR 满阶「旅伴」换旅装异画；全 100 城新增 AI 第二场景（`assets/travel/v7/photo-*.jpg`）。契约见 [docs/TRAVEL-V7-SPEC.md](docs/TRAVEL-V7-SPEC.md) 与 [docs/TRAVEL-V7-DIRECTION.md](docs/TRAVEL-V7-DIRECTION.md)。
- **出门时的食堂**：不能直接喂食（`/feed` 会拒绝）。食堂隐藏饱食 / 水分与心情徽章，奶蛙改说随机出门台词，
  委托页显示「鲨猪不在家，暂无委托」，饭点转盘保留（可以继续囤食材）；「菜单」正下方出现「寄便当」，
  一盒最多 3 件、一趟一份，归来先保底 50 再加便当增益（封顶 100）并留一张空饭盒回执。
- **老七拳**　点中两次，第三拳按住，指针进入金区时松手。三星重拳额外造成 160 点伤害，错过金区会保留星星。BOSS 战完美弹反也能攒满三星。
- **乐恩脚**　纯揍版每局三脚，按住拖动看弹道，穿过三道星环依次加 100、150、200 分。
  BOSS 版「金锅大满贯」保留切配、打料、掌火、上菜四段，满分 400。成功上菜按总分恢复食堂饱食和水分，每天首次成功发奖。
  详见 [docs/FIGHT-SLICE.md](docs/FIGHT-SLICE.md)。
- **敲键盘模式 / 桌面窗**：右键菜单「⌨️ 敲键盘模式」进入 bongo；设置里可开桌面模式（独立透明桌面窗）。
  详见 [docs/BONGO-MODE.md](docs/BONGO-MODE.md)。
- **其他**：对话、设置、勿扰、碎碎念、动作预览；委托每日三张（含长本事的对话纸）。

## 安装

前置：`node >= 22`、`dsh` 已安装（`npm i -g @deepseek-ai/dsh`）。

```bash
git clone https://github.com/Zzzdaydayup/sharkpig.git
cd sharkpig
```

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1        # Windows
```
```bash
bash scripts/install.sh                                       # macOS / Linux
```

`install.ps1` 默认只做：检查 `node` / `dsh` → `dsh plugin --profile web add file:<本仓库>`。
**默认不装 `dsh-pet`、不拷 `pet/`、不打补丁**。只有 `-WithDshPet` 才会额外装旧回退渲染
（dsh-pet + `pet/` 素材 + `tools/patch-client.mjs`）。

| 参数 | 用途 |
|---|---|
| `-WithDshPet` | 额外安装旧回退渲染（dsh-pet + 素材 + 补丁） |
| `-SkipPet` | 兼容旧习惯：不装 dsh-pet（默认即如此） |
| `-SkipAssets` | 不动 `~/.dsh/dsh-pet/pet/` 里的素材 |
| `-SkipPatch` | 不打 dsh-pet 的两个补丁 |
| `-SkipPlugin` | 只装素材 / 补丁，不装插件 |
| `-Profile <name>` | DSH profile，默认 `web` |
| `-DshHome <path>` | DSH_HOME，默认 `$env:DSH_HOME` 或 `%USERPROFILE%\.dsh` |

只装插件也可以：

```powershell
dsh plugin --profile web add file:D:/pet/dsh-pet-games
```

### 装完必须做

1. **重启 `dsh web`**（首次安装让 Cordis 加载插件），然后刷新 DSH 页面。
2. 右键宠物，非 away 时应有十项：
   `🍅 番茄钟 / 🐷 猪猪食堂 / 🍀 旅行 / 🥊 打鲨猪 / 💬 对话 / ⚙ 设置 / 🔔 勿扰：关 / 🌀 碎碎念 / 🎬 动作 / ⌨️ 敲键盘模式`。
   出门（away）时只有 `🐷 猪猪食堂 / 🍀 旅行` 两项。
3. 接口验证：`GET /sharkpig-games/state`。DSH Web 启用登录鉴权后，未带会话的裸 curl 返回 401 属正常；
   请在已登录的浏览器会话里查看，或使用启动日志里的 token 地址登录后再请求。

遇到问题：见 [AGENTS.md](AGENTS.md)（给 AI agent 的安装 / 排障手册，人也能照着做）。

## 更新与卸载

```powershell
# 更新：重新执行 add / update 后重启 dsh web
dsh plugin --profile web add file:D:/pet/dsh-pet-games
# 卸载
dsh plugin --profile web remove dsh-pet-games
```

存档不受影响。存档在 `~/.dsh/dsh-pet/sharkpig-games.json`：
写盘前轮转 `.lastgood`，主档损坏会备份为 `.corrupt-<时间戳>` 并回滚；升级/重装/卸载不动它。

## 数据与隐私

- 所有游戏进度、存档、截图、素材都在本机；插件不向外上报。
- 对话、委托「长本事」、日记 / 明信片的 AI 文案走 DSH 当前配置的模型（通过 DSH 自身的账号 / 模型设置），没有额外账号或第三方上报。
- 调试接口 `/grant` `/reset` `/clear` `/selftest` 需要请求头 `x-dsh-games-dev: 1`。

## 开发

```powershell
node scripts/build-client.mjs            # lib/client/parts/*.js + core/fight.js → lib/client.js / client-build.json
node scripts/build-client.mjs --check    # 产物一致性门禁
node --test "test/client/*.test.mjs"     # 客户端逻辑、渲染和源码守卫
npm test                                 # 核心逻辑和集成测试
npm run accept                           # 临时 DSH + Chrome，含两款游戏、两次旅行和存档往返
npm run profile:travel                   # 单独测旅行的昼夜场景、暂停、减少动态效果和 CPU 降速
npm run verify                           # 依次运行核心、集成、客户端和完整验收
powershell -File scripts/precommit.ps1   # BOM / doc-gate / ESM 语法 / build 自证 / 图集门禁
```

- Windows 验收需要 Node.js 22 以上、DSH、Chrome（可用 `CHROME_PATH` 指定）和开发依赖 `playwright-core`（`npm install`）。
- 验收会在临时目录安装当前插件，核对文件哈希和运行中的构建号，结束后关闭并清理沙箱。默认用 3099，端口占用时可以用 `npm run accept -- -Port 3119`。脚本拒绝连接 3080。
- 浏览器实测记录、截图和汇总报告保存在 `test/out/accept-*/`。旅行测试只调整沙箱内的出发和到期时间，由宿主完成归来。模型输出、超时、重复请求和迟到结果用可控的模拟流单独测试。
- 性能测试请单独运行。结果在 `test/out/travel-*/metrics.json` 及同目录截图里。每个场景采样约 3.2 秒，`taskMs` 为浏览器主线程每秒执行任务的毫秒数，`p95` 为 rAF 间隔第 95 百分位（毫秒），`main` 和 `pig` 是桌宠与旅行角色的绘制次数。降速只作用于浏览器 CPU，rAF 回调频率不能代表屏幕实际帧率。
- 在 `runs` 中找到 `label` 为 `stress` 的记录。`scenes.garden` 使用 4 倍降速，带数字后缀的花园使用对应倍率。`passive` 比较 6 倍降速下关闭逐帧探针和追踪后的开销。这里的 `pigP95` 是角色实际绘制间隔的第 95 百分位，包含动作停帧。分层对照仅向测试页面临时注入样式。
- 客户端有 44 个 `lib/client/parts/*.js` 片段，由 `scripts/build-client.mjs` 拼成 `lib/client.js`；**别手改 `lib/client.js`**。
- 改代码后的完整流程、staging、构建自证与踩坑红线见 [AGENTS.md](AGENTS.md)。
- 架构、模块与依赖规则见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；设计契约见本仓库 `docs/` 下的
  [TRAVEL-V7-SPEC.md](docs/TRAVEL-V7-SPEC.md)、[TRAVEL-V7-DIRECTION.md](docs/TRAVEL-V7-DIRECTION.md)、[TRAVEL-V6-SPEC.md](docs/TRAVEL-V6-SPEC.md)、[TRAVEL-V5.2-SPEC.md](docs/TRAVEL-V5.2-SPEC.md)、
  [CANTEEN-V4.md](docs/CANTEEN-V4.md)、[FIGHT-SLICE.md](docs/FIGHT-SLICE.md)、[BONGO-MODE.md](docs/BONGO-MODE.md)。

## License

MIT
