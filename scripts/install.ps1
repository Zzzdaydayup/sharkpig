# 兼容入口：真正的安装脚本在仓库根目录
#
# 旧文档/脚本里写的是 scripts\install.ps1，这里直接转发过去，避免两套逻辑各改各的。
# 参数（-Profile / -DshHome / -SkipPet / -SkipAssets / -SkipPatch / -SkipPlugin）都会透传。
param(
  [string]$Profile = 'web',
  [string]$DshHome = $(if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }),
  [switch]$SkipPet,
  [switch]$SkipAssets,
  [switch]$SkipPatch,
  [switch]$SkipPlugin
)
$rootInstall = Join-Path (Split-Path $PSScriptRoot -Parent) 'install.ps1'
if (-not (Test-Path $rootInstall)) { Write-Host ('找不到根目录安装脚本：' + $rootInstall) -ForegroundColor Red; exit 1 }

$argv = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $rootInstall, '-Profile', $Profile, '-DshHome', $DshHome)
if ($SkipPet) { $argv += '-SkipPet' }
if ($SkipAssets) { $argv += '-SkipAssets' }
if ($SkipPatch) { $argv += '-SkipPatch' }
if ($SkipPlugin) { $argv += '-SkipPlugin' }
& powershell @argv
exit $LASTEXITCODE
