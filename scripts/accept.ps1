param([ValidateRange(1024,65535)][int]$Port = 3099, [switch]$TravelProfile, [switch]$Desktop)
# 全新 DSH 沙箱，按插件真正打包后的内容验收。
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot\dsh-home-guard.ps1"
if ($Port -eq 3080) { throw '禁止使用用户端口' }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "端口 $Port 已占用" }
$originalHome = $env:DSH_HOME
$originalNodePath = $env:NODE_PATH
$originalElectron = $env:SPG_ELECTRON_PATH
$originalTrace = $env:SPG_DESKTOP_TRACE
$originalTest = $env:SPG_DESKTOP_E2E
Push-Location $root
$sandbox = New-SandboxDshHome -Prefix 'spg-accept'
try {
  $env:DSH_HOME = Assert-DshHomeSafe $sandbox 'accept'
  $bundled = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\node_modules'
  $env:NODE_PATH = (@($originalNodePath, $bundled) | Where-Object { $_ }) -join ';'
  node -p "require.resolve('playwright-core')"
  if ($LASTEXITCODE) { throw '缺少 playwright-core，请安装开发依赖' }
  node scripts/build-client.mjs --check
  if ($LASTEXITCODE) { throw '客户端产物与源码不符' }
  & dsh.cmd plugin --profile web add ('file:' + $root.Replace('\','/'))
  if ($LASTEXITCODE) { throw '插件安装失败' }
  $installed = Join-Path $sandbox 'profiles\web\node_modules\dsh-pet-games'
  foreach ($file in @('core/fight.js','core/second-life.js','core/second-life-v6.js','adapters/dsh/travel-routes.js','adapters/dsh/life-routes.js','adapters/dsh/life-llm.js','lib/client.js','lib/index.js','assets/desktop/desktop.js','assets/desktop-shell/main.cjs','assets/desktop-shell/preload.cjs','adapters/dsh/desktop-routes.js','adapters/dsh/routes.js','lib/client/parts/84-runtime.js','lib/client/parts/89b-bongo.js')) {
    $hash = (Get-FileHash (Join-Path $installed $file)).Hash
    if ($hash -ne (Get-FileHash $file).Hash) { throw "安装的文件版本不符 $file" }
    Write-Host "$file $hash"
  }
  if ($Desktop) {
    if (!$originalElectron) { $env:SPG_ELECTRON_PATH = Join-Path $env:USERPROFILE '.dsh\electron\electron.exe' }
    if (!(Test-Path -LiteralPath $env:SPG_ELECTRON_PATH)) { throw '请设置 SPG_ELECTRON_PATH 指向 electron.exe' }
    $env:SPG_DESKTOP_TRACE = Join-Path $sandbox 'desktop.log'
    $env:SPG_DESKTOP_E2E = '1'
  }
  & "$PSScriptRoot\staging.ps1" -StagingHome $sandbox -Port $Port -Action start
  if ($Desktop) {
    node test/e2e/accept.mjs "http://127.0.0.1:$Port" --desktop
  } elseif ($TravelProfile) {
    node test/e2e/travel-profile.mjs "http://127.0.0.1:$Port"
  } else {
    & "$root\test\run.ps1" -Api "http://127.0.0.1:$Port/sharkpig-games"
  }
  if ($LASTEXITCODE) { throw '验收失败，见 test/out 及上面的断言' }
} finally {
  $env:DSH_HOME = $originalHome
  $env:NODE_PATH = $originalNodePath
  $env:SPG_ELECTRON_PATH = $originalElectron
  $env:SPG_DESKTOP_TRACE = $originalTrace
  $env:SPG_DESKTOP_E2E = $originalTest
  Pop-Location
  if (Test-Path "$sandbox\web-$Port.pid") {
    & "$PSScriptRoot\staging.ps1" -StagingHome $sandbox -Port $Port -Action stop
  }
  Assert-Deletable $sandbox
  Remove-SandboxDshHome $sandbox
}
