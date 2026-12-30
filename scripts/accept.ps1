param([ValidateRange(1024,65535)][int]$Port = 3099, [switch]$TravelProfile)
# 全新 DSH 沙箱，按插件真正打包后的内容验收。
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot\dsh-home-guard.ps1"
if ($Port -eq 3080) { throw '禁止使用用户端口' }
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "端口 $Port 已占用" }
$originalHome = $env:DSH_HOME
$originalNodePath = $env:NODE_PATH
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
  foreach ($file in @('core/fight.js','core/second-life.js','core/second-life-v6.js','adapters/dsh/travel-routes.js','adapters/dsh/life-routes.js','adapters/dsh/life-llm.js','lib/client.js','lib/index.js')) {
    $hash = (Get-FileHash (Join-Path $installed $file)).Hash
    if ($hash -ne (Get-FileHash $file).Hash) { throw "安装的文件版本不符 $file" }
    Write-Host "$file $hash"
  }
  & "$PSScriptRoot\staging.ps1" -StagingHome $sandbox -Port $Port -Action start
  if ($TravelProfile) {
    node test/e2e/travel-profile.mjs "http://127.0.0.1:$Port"
  } else {
    & "$root\test\run.ps1" -Api "http://127.0.0.1:$Port/sharkpig-games"
  }
  if ($LASTEXITCODE) { throw '验收失败，见 test/out 及上面的断言' }
} finally {
  $env:DSH_HOME = $originalHome
  $env:NODE_PATH = $originalNodePath
  Pop-Location
  if (Test-Path "$sandbox\web-$Port.pid") {
    & "$PSScriptRoot\staging.ps1" -StagingHome $sandbox -Port $Port -Action stop
  }
  Assert-Deletable $sandbox
  Remove-SandboxDshHome $sandbox
}
