# 备份 DSH 用户数据根（会话 / 存档 / 插件配置）
#
# 为什么需要它：2026-11-27 有个探针把 ~/.dsh 整个删了，367 轮会话无法恢复。
# 规则能约束 agent，防不住脚本 bug、磁盘故障和误操作——只有备份是兜底。
#
# 用法：
#   powershell -File scripts\backup-dsh-home.ps1              # 打一份
#   powershell -File scripts\backup-dsh-home.ps1 -Keep 20     # 保留最近 20 份
#
# 备份内容（白名单，不打包 node_modules / 缓存）：
#   sessions\            会话日志（最重要，删了就没了）
#   storages\            workspace 索引 / 投影缓存
#   profiles\*.yml|json  profile 清单（不含 node_modules）
#   dsh-pet\*.json*      桌宠存档与配置
#   .credentials.yaml *不备份*（账号凭据不进仓库目录）
param(
  [int]$Keep = 10,
  [string]$OutDir = (Join-Path (Split-Path $PSScriptRoot -Parent) '.dsh-backups')
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'dsh-home-guard.ps1')

$dshHome = Assert-DshHomeSafe (Get-DshHomePath) 'backup-dsh-home'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$stage = New-SandboxDshHome 'spg-backup'
$zip = Join-Path $OutDir ("dsh-home-$stamp.zip")

try {
  foreach ($item in @('sessions', 'storages')) {
    $src = Join-Path $dshHome $item
    if (Test-Path $src) { Copy-Item $src (Join-Path $stage $item) -Recurse -Force }
  }
  $profiles = Join-Path $dshHome 'profiles'
  if (Test-Path $profiles) {
    foreach ($p in (Get-ChildItem $profiles -Directory)) {
      $dst = Join-Path $stage ('profiles\' + $p.Name)
      New-Item -ItemType Directory -Force -Path $dst | Out-Null
      foreach ($f in @('package.json', 'cordis.yml', 'cordis.patch.yml', 'pnpm-workspace.yaml')) {
        $fp = Join-Path $p.FullName $f
        if (Test-Path $fp) { Copy-Item $fp $dst -Force }
      }
    }
  }
  $petDir = Join-Path $dshHome 'dsh-pet'
  if (Test-Path $petDir) {
    $dstPet = Join-Path $stage 'dsh-pet'
    New-Item -ItemType Directory -Force -Path $dstPet | Out-Null
    Get-ChildItem $petDir -File | Where-Object { $_.Name -like '*.json' -or $_.Name -like '*.jsonc' -or $_.Name -like '*.lastgood' -or $_.Name -like '*.bak*' } |
      ForEach-Object { Copy-Item $_.FullName $dstPet -Force }
    $bk = Join-Path $petDir 'backups'
    if (Test-Path $bk) { Copy-Item $bk (Join-Path $dstPet 'backups') -Recurse -Force }
  }

  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -CompressionLevel Optimal
  $mb = [math]::Round((Get-Item $zip).Length / 1MB, 1)
  Write-Host ("  备份完成：$zip（{0} MB）" -f $mb) -ForegroundColor Green
} finally {
  Remove-SandboxDshHome $stage
}

$old = Get-ChildItem $OutDir -Filter 'dsh-home-*.zip' | Sort-Object Name -Descending | Select-Object -Skip $Keep
foreach ($f in $old) { Remove-Item $f.FullName -Force; Write-Host ("  清理旧备份：" + $f.Name) -ForegroundColor DarkGray }
