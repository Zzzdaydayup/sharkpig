# 鲨猪 · 一键安装
#
# 三件事：装桌宠本体(dsh-pet) -> 把角色素材拷进 DSH -> 把本插件装进 profile。
#
# 用法（在仓库根目录）：
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -Profile web
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipPet      # 已经装过 dsh-pet
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipAssets   # 只装插件，不动素材
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -SkipPatch    # 不打 dsh-pet 的两个补丁
param(
  [string]$Profile = 'web',
  [string]$DshHome = $(if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }),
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

if (-not $SkipPet) {
  Step '安装桌宠本体 dsh-pet'
  $dump = ''
  try { $dump = (dsh --profile $Profile --dump-config 2>&1 | Out-String) } catch { }
  if ($dump -match 'id: dsh-pet\b') { Ok 'dsh-pet 已安装' }
  else {
    dsh plugin --profile $Profile add dsh-pet
    if ($LASTEXITCODE -ne 0) { Write-Host '  dsh-pet 安装失败' -ForegroundColor Red; exit 1 }
    Ok 'dsh-pet 安装完成'
  }
}

if (-not $SkipAssets) {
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

if (-not $SkipPatch) {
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
Write-Host '  1. 重启 dsh web（Cordis 只在启动时加载插件）'
Write-Host '  2. 刷新页面，右键宠物应出现「🍅 番茄钟 / 🐷 猪猪食堂 / 🔔 勿扰：关」'
Write-Host '  3. 设置 -> 桌宠配置 -> 鲨猪：把「显示位置」设为 web 或 both'
Write-Host '  4. 验证接口：' -NoNewline
Write-Host '   curl.exe -s http://127.0.0.1:3080/sharkpig-games/state' -ForegroundColor DarkGray
Write-Host '  5. 换角色包 / 改名字：见 docs/CHARACTER.md' -ForegroundColor DarkGray
