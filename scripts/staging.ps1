# staging.ps1 —— 受守卫的 staging 宿主（启动/停止/状态）
#
# 为什么存在：2026-12-05 有两次把 staging 起在了真实 user home 下（误用了 PowerShell 只读
# 自动变量 `$home`，赋值失败后 Join-Path $null 落到了 %USERPROFILE%）。真实 home 被 DSH
# 启动过程写入了 profiles/storages 等目录，虽然已清理、用户存档未受影响，但这类错误一次都不该有。
#
# 本脚本强制三件事：
#   1) staging home 必须在 %TEMP% 下，且带 .spg-sandbox 标记（scripts/dsh-home-guard.ps1）；
#   2) 拒绝真实 home（%USERPROFILE%\.dsh）和用户主目录；
#   3) 不允许操作 3080（用户线上宿主），只服务 staging 端口。
#
# 参数名故意叫 -StagingHome 而不是 -Home：PowerShell 变量不区分大小写，`$Home` 是只读自动变量。
#
# 用法：
#   powershell -File scripts/staging.ps1 -StagingHome "$env:TEMP\spg-staging-xxx" -Action start
#   powershell -File scripts/staging.ps1 -StagingHome ... -Action status
#   powershell -File scripts/staging.ps1 -StagingHome ... -Action stop
param(
  [Parameter(Mandatory = $true)][string]$StagingHome,
  [int]$Port = 3099,
  [ValidateSet('start', 'stop', 'status')][string]$Action = 'start'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $root 'scripts\dsh-home-guard.ps1')

function Log([string]$m) { Write-Host ('  ' + $m) }

if ($Port -eq 3080) { throw 'staging.ps1 不允许操作 3080（用户线上宿主）' }

$p = [IO.Path]::GetFullPath($StagingHome).TrimEnd('\')
$userHome = [IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\')
$realHome = Join-Path $userHome '.dsh'
$tempRoot = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')

if ($p -ieq $realHome) { throw ('拒绝：staging home 不能是真实 home：' + $p) }
[void](Assert-DshHomeSafe $p 'scripts/staging.ps1')
if ((Split-Path $p -Parent) -ine $tempRoot -or ((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw ('拒绝：staging home 必须在 %TEMP% 下，实际 ' + $p)
}
if (-not (Test-Path (Join-Path $p '.spg-sandbox'))) {
  throw ('拒绝：staging home 缺少 .spg-sandbox 标记（用 dsh-home-guard 的 New-SandboxDshHome 建）：' + $p)
}

$dsh = Join-Path $env:APPDATA 'npm\node_modules\@deepseek-ai\dsh\lib\bin.js'
$log = Join-Path $p 'web.log'
$err = Join-Path $p 'web.err.log'
$pidPath = Join-Path $p "web-$Port.pid"

function Port-Owner([int]$port) {
  return (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
}
function Wait-PortFree([int]$port, [int]$seconds = 20) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until -and (Port-Owner $port)) { Start-Sleep -Milliseconds 300 }
  return -not (Port-Owner $port)
}

switch ($Action) {
  'stop' {
    $owner = Port-Owner $Port
    if ($owner) {
      $proc = Get-Process -Id $owner -ErrorAction Stop
      if (!(Test-Path $pidPath) -or (Get-Content $pidPath -Raw).Trim() -ne "$owner/$($proc.StartTime.Ticks)") {
        throw "端口 $Port 不属于这个沙箱，拒绝停止"
      }
      Log ('停止 pid ' + $owner)
      Stop-Process -InputObject $proc -Force
    }
    if (Wait-PortFree $Port) { Log ('端口 ' + $Port + ' 已释放') } else { throw ('端口 ' + $Port + ' 仍被占用') }
  }
  'status' {
    try {
      $rt = (Invoke-WebRequest -UseBasicParsing ('http://127.0.0.1:' + $Port + '/sharkpig-games/runtime') -TimeoutSec 5).Content
      Log ('runtime: ' + $rt)
    } catch {
      Log ('未运行或不可达：' + $Port)
    }
  }
  'start' {
    if (-not (Test-Path $dsh)) { throw ('找不到 dsh bin.js：' + $dsh) }
    $owner = Port-Owner $Port
    if ($owner) { throw "端口 $Port 已占用，拒绝抢占" }
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 2MB) { Remove-Item $log -Force -ErrorAction SilentlyContinue }
    $env:DSH_HOME = $p
    $nodePath = Join-Path $env:LOCALAPPDATA 'Programs\node-v24.24.0-win-x64\node.exe'
    if (!(Test-Path $nodePath)) { $nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source }
    $proc = Start-Process -FilePath $nodePath -ArgumentList @(('"' + $dsh + '"'), 'web', '--no-open', '--port', "$Port") `
      -RedirectStandardOutput $log -RedirectStandardError $err -WindowStyle Hidden -PassThru
    Set-Content -LiteralPath $pidPath -Value "$($proc.Id)/$($proc.StartTime.Ticks)" -Encoding ASCII
    Log ('已启动 pid ' + $proc.Id + '，home=' + $p)

    $up = $false
    for ($i = 0; $i -lt 40; $i++) {
      Start-Sleep -Seconds 1
      try {
        $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
        $token = $null
        $m0 = Select-String -LiteralPath $log -Pattern 'token=([A-Za-z0-9_-]+)' -ErrorAction SilentlyContinue | Select-Object -Last 1
        if ($m0) { $token = $m0.Matches[0].Groups[1].Value }
        if ($token) {
          $null = Invoke-WebRequest -UseBasicParsing -Uri ('http://127.0.0.1:' + $Port + '/?token=' + $token) -TimeoutSec 2 -WebSession $session
        }
        $null = Invoke-WebRequest -UseBasicParsing ('http://127.0.0.1:' + $Port + '/sharkpig-games/state') -TimeoutSec 2 -WebSession $session
        $up = $true
        break
      } catch { }
    }
    if (-not $up) { throw ('staging 未起来，看 ' + $err) }

    $m = Select-String -Path $log -Pattern 'token=([A-Za-z0-9_-]+)' | Select-Object -Last 1
    if ($m) {
      $token = $m.Matches[0].Groups[1].Value
      Set-Content -Path (Join-Path $p 'token.txt') -Value $token -Encoding ASCII
      Log ('token 已写入 ' + (Join-Path $p 'token.txt'))
    } else {
      Log ('WARN 没在日志里找到 token：' + $log)
    }
    try { Log ('runtime: ' + (Invoke-WebRequest -UseBasicParsing ('http://127.0.0.1:' + $Port + '/sharkpig-games/runtime') -TimeoutSec 5).Content) } catch { }
  }
}
