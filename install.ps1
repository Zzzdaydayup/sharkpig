# 鲨猪 · 一键安装
#
# **默认只装本插件**，不需要 dsh-pet（自带 Canvas2D 运行时 + 图集）。
# 想要旧回退路径（dsh-pet 的 webm 演出）再显式 -WithDshPet。
#
# 用法（在仓库根目录）：
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Profile web
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -WithDshPet   # 额外装旧回退渲染
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipAssets   # 只装插件，不动素材
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipPatch    # 不打 dsh-pet 的两个补丁
param(
  [string]$Profile = 'web',
  [string]$DshHome = $(if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }),
  [switch]$WithDshPet,
  [switch]$SkipPet,
  [switch]$SkipAssets,
  [switch]$SkipPatch,
  [switch]$SkipPlugin
)

$ErrorActionPreference = 'Stop'

function Step($m) { Write-Host ""; Write-Host "=== $m ===" -ForegroundColor Cyan }
function Ok($m) { Write-Host "  OK   $m" -ForegroundColor Green }
function Warn($m) { Write-Host "  !    $m" -ForegroundColor Yellow }

$root = $PSScriptRoot

Step '环境检查'
if (-not (Get-Command dsh -ErrorAction SilentlyContinue)) {
  Write-Host '  找不到 dsh：先 npm i -g @deepseek-ai/dsh' -ForegroundColor Red
  exit 1
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host '  找不到 node：需要 >= 22' -ForegroundColor Red
  exit 1
}
$nodeMajor = [int](((node -v) -replace '^v', '') -split '\.')[0]
if ($nodeMajor -lt 22) {
  Write-Host ("  node 版本过低：" + (node -v) + "，需要 >= 22") -ForegroundColor Red
  exit 1
}
Ok ("node " + (node -v) + " / " + ((dsh --version 2>&1) | Select-Object -First 1))
Ok ("DSH_HOME = " + $DshHome)

$dump = ''
try { $dump = (dsh --profile $Profile --dump-config 2>&1 | Out-String) } catch { }
# 整行精确匹配：`id: dsh-pet` 不能误命中 `id: dsh-pet-games`（\b 在连字符前是边界）。
$petInstalled = [bool]($dump -match '(?m)^\s*-?\s*id:\s*dsh-pet\s*$')

if ($WithDshPet -and -not $petInstalled -and -not $SkipPet) {
  Step '安装旧回退渲染 dsh-pet（-WithDshPet）'
  dsh plugin --profile $Profile add dsh-pet
  if ($LASTEXITCODE -ne 0) { Write-Host '  dsh-pet 安装失败' -ForegroundColor Red; exit 1 }
  Ok 'dsh-pet 安装完成'
  $petInstalled = $true
} elseif (-not $petInstalled) {
  Ok '不需要 dsh-pet（自带 Canvas2D 运行时 + 图集；要旧回退再加 -WithDshPet）'
}

if ($petInstalled -and -not $SkipAssets) {
  Step '安装角色素材'
  $srcPet = Join-Path $root 'pet'
  if (-not (Test-Path $srcPet)) {
    Warn ('仓库里没有 pet 目录：' + $srcPet + '（可以用 -SkipAssets 跳过）')
  } else {
    $dstPet = Join-Path $DshHome 'dsh-pet\pet'
    New-Item -ItemType Directory -Force -Path $dstPet | Out-Null
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    foreach ($name in @('鲨猪-config.jsonc', '鲨猪-animation', '鲨猪-memes')) {
      $from = Join-Path $srcPet $name
      if (-not (Test-Path $from)) { Warn ('跳过（仓库里没有）：' + $name); continue }
      $to = Join-Path $dstPet $name
      if (Test-Path $to) {
        $bak = "$to.bak-$stamp"
        Move-Item $to $bak -Force
        Write-Host ("  已备份旧版本 -> " + $bak) -ForegroundColor DarkGray
      }
      Copy-Item $from $to -Recurse -Force
      Ok ('已安装：' + $name)
    }
  }
}

if ($petInstalled -and -not $SkipPatch) {
  Step '修 dsh-pet 的两个已知问题（白闪 / 工作状态卡死）'
  $patcher = Join-Path $root 'tools\patch-client.mjs'
  if (-not (Test-Path $patcher)) {
    Warn '未找到 tools\patch-client.mjs，跳过'
  } else {
    $env:DSH_HOME = $DshHome
    & node $patcher
    if ($LASTEXITCODE -ne 0) { Warn '补丁未完全应用（插件本身仍可正常使用）' } else { Ok '补丁已应用' }
  }
}

if (-not $SkipPlugin) {
  Step '安装游戏插件 dsh-pet-games'
  dsh plugin --profile $Profile add ('file:' + $root)
  if ($LASTEXITCODE -ne 0) { Write-Host '  插件安装失败' -ForegroundColor Red; exit 1 }
  Ok '插件安装完成'
}

Step '完成'
Write-Host '接下来：'
Write-Host '  1. 重启 dsh web（首次安装让 Cordis 加载插件），然后刷新 DSH 页面'
Write-Host '  2. 右键宠物应出现十项：'
Write-Host '     🍅 番茄钟 / 🐷 猪猪食堂 / 🍀 旅行 / 🥊 打鲨猪 / 💬 对话 / ⚙ 设置'
Write-Host '     🔔 勿扰：关 / 🌀 碎碎念 / 🎬 动作 / ⌨️ 敲键盘模式'
Write-Host '     出门（away）时只有「🐷 猪猪食堂 / 🍀 旅行」两项'
if ($petInstalled) { Write-Host '  3. 设置 -> 桌宠配置 -> 鲨猪：把「显示位置」设为 web 或 both（仅旧回退渲染需要）' }
Write-Host '  4. 验证接口：GET /sharkpig-games/state（DSH Web 有登录鉴权，未带会话返回 401 属正常）' -ForegroundColor DarkGray
Write-Host '  5. 换角色包 / 改名字：见 docs/CHARACTER.md' -ForegroundColor DarkGray
