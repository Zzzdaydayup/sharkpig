param(
  [int]$IntervalSec = 5,
  [int]$FailThreshold = 3,
  [string]$ApiUrl = 'http://127.0.0.1:3080/sharkpig-games/state',
  [switch]$Once,
  [switch]$DryRun,
  [switch]$NoRestartDsh
)

$ErrorActionPreference = 'Continue'
# External watchdog for dsh-pet-games. ASCII-only (PowerShell 5.1 + non-BOM UTF-8 issue).

$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$profileLib = Join-Path $dshHome 'profiles\web\node_modules\dsh-pet-games\lib'
$patch = Join-Path $dshHome 'profiles\web\cordis.patch.yml'
$goodRoot = Join-Path $dshHome 'dsh-pet\plugin-good'
$logFile = Join-Path $dshHome 'dsh-pet\watchdog.log'
$leaderFile = Join-Path $dshHome 'dsh-pet\watchdog.pid'
$pauseFile = Join-Path $dshHome 'dsh-pet\watchdog.pause'
# 硬单实例锁：重复实例在启动瞬间退出（leader 文件只能"接管"，挡不住短暂并存）
$script:mutex = New-Object System.Threading.Mutex($false, 'Global\dsh-pet-games-watchdog')
# A previous watchdog killed with Stop-Process leaves the mutex abandoned. WaitOne(0)
# then throws AbandonedMutexException on the caller, and an uncaught throw makes the
# new watchdog exit without a log line (seen 2026-12-06). Treat it as "acquired":
# .NET hands ownership to this thread when it throws.
$gotMutex = $false
try { $gotMutex = $script:mutex.WaitOne(0) }
catch [System.Threading.AbandonedMutexException] { $gotMutex = $true }
if (-not $gotMutex) {
  Write-Host 'another watchdog owns the mutex; exit'
  exit 0
}

$maxRecover = 3
$recoveries = 0

function Log([string]$msg) {
  $line = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $msg
  try { Add-Content -Path $logFile -Value $line -Encoding UTF8 } catch { }
  Write-Host $line
}

function Test-Port {
  try { return [bool](Get-NetTCPConnection -LocalPort 3080 -State Listen -ErrorAction Stop) }
  catch { return $false }
}

function Test-Plugin {
  try {
    $r = Invoke-WebRequest $ApiUrl -UseBasicParsing -TimeoutSec 4
    if ($r.StatusCode -ne 200) { return @{ ok = $false; why = 'status' } }
    $j = $r.Content | ConvertFrom-Json
    $err = $j.debug.moodAnim.lastTickError
    if ($err -and $err.message) {
      $age = ([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds - [double]$err.at
      if ($age -lt 120000) { return @{ ok = $false; why = 'tick error' } }
    }
    return @{ ok = $true; why = '' }
  } catch { return @{ ok = $false; why = 'unreachable' } }
}

function Get-NewestGood {
  if (-not (Test-Path $goodRoot)) { return $null }
  $d = Get-ChildItem $goodRoot -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending
  if (-not $d) { return $null }
  return $d[0].FullName
}

# 2026-12-06 incident: the profile install is a junction to the repo
# (node_modules/dsh-pet-games -> D:\pet\dsh-pet-games). Copying a stale
# plugin-good snapshot into that path writes THROUGH the link into the repo,
# silently replacing the current lib code (12-04 index/client over R6).
# A link means "repo is authoritative": never restore through it.
function Test-PluginIsLink {
  $pluginDir = Split-Path $profileLib -Parent
  try {
    $item = Get-Item -LiteralPath $pluginDir -Force -ErrorAction Stop
    return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
  } catch { return $false }
}

function Restore-GoodFiles {
  $good = Get-NewestGood
  if (-not $good) { Log 'no good snapshot'; return $false }
  if (Test-PluginIsLink) {
    Log ('plugin is a junction/link; skip restore from ' + $good + ' (repo is authoritative)')
    return $true
  }
  if ($DryRun) { Log ('[dry-run] restore from ' + $good); return $true }
  foreach ($f in @('index.js', 'client.js')) {
    $src = Join-Path $good $f
    if (Test-Path $src) { Copy-Item $src (Join-Path $profileLib $f) -Force }
  }
  Log ('restored lib from ' + $good)
  return $true
}

function Invoke-Reload {
  if (-not (Test-Path $patch)) { Log 'reload skipped: no patch'; return }
  if ($DryRun) { Log '[dry-run] would reload'; return }
  $orig = [IO.File]::ReadAllText($patch, [Text.Encoding]::UTF8)
  try {
    $tmp = "$patch.wtmp"
    [IO.File]::WriteAllText($tmp, ($orig.TrimEnd() + "`r`n`r`n- id: dsh-pet-games`r`n  disabled: true`r`n"), (New-Object System.Text.UTF8Encoding($false)))
    Move-Item $tmp $patch -Force
    Start-Sleep -Seconds 5
  } finally {
    $tmp2 = "$patch.wtmp2"
    [IO.File]::WriteAllText($tmp2, $orig, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item $tmp2 $patch -Force
    Start-Sleep -Seconds 8
  }
}

function Start-DshWeb {
  if ($DryRun) { Log '[dry-run] would start dsh web'; return $true }
  $running = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -like '*dsh*web*' }
  if ($running) {
    Log 'dsh web process present, waiting for port'
    $until = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $until) { Start-Sleep -Seconds 3; if (Test-Port) { Log 'port is back'; return $true } }
    return $false
  }
  # 用 node bin.js 直接起（dsh 是 .ps1 包装，PowerShell -Command 起出来的会跟着退出）；
  # 输出重定向到日志，失败时才有据可查。
  $bin = Join-Path $env:APPDATA 'npm\node_modules\@deepseek-ai\dsh\lib\bin.js'
  if (-not (Test-Path $bin)) { Log ('bin.js not found: ' + $bin); return $false }
  $outLog = Join-Path $dshHome 'dsh-pet\dsh-web.log'
  $errLog = Join-Path $dshHome 'dsh-pet\dsh-web.err.log'
  Log ('starting dsh web via node (' + $bin + ')')
  try {
    Start-Process -FilePath 'node.exe' -ArgumentList @($bin, 'web', '--no-open') `
      -RedirectStandardOutput $outLog -RedirectStandardError $errLog -WindowStyle Hidden | Out-Null
  } catch { Log ('spawn failed: ' + $_.Exception.Message); return $false }
  $until2 = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $until2) { Start-Sleep -Seconds 3; if (Test-Port) { Log 'dsh web is up'; return $true } }
  Log 'dsh web did not come up in 90s'
  return $false
}

function Invoke-Recovery {
  if (-not (Test-Port)) {
    Log 'PORT DOWN: restoring good files, then trying to start dsh web'
    [void](Restore-GoodFiles)
    if ($NoRestartDsh) { Log 'restart disabled' } else { [void](Start-DshWeb) }
    return
  }
  if (Restore-GoodFiles) {
    Invoke-Reload
    $r = Test-Plugin
    if ($r.ok) { Log 'recovered: plugin healthy' } else { Log ('rollback done, still unhealthy: ' + $r.why) }
  }
}

try { Set-Content -Path $leaderFile -Value $PID -Encoding ASCII } catch { }
Log ('watchdog started pid=' + $PID + ' interval=' + $IntervalSec + ' threshold=' + $FailThreshold)

$fails = 0
while ($true) {
  # 部署/测试期间允许外部暂停，避免把正在写的新版本回滚掉（已实际坑过多次）
  if (Test-Path $pauseFile) {
    try { $age = ((Get-Date) - (Get-Item $pauseFile).LastWriteTime).TotalMinutes } catch { $age = 0 }
    if ($age -lt 10) { Start-Sleep -Seconds 3; continue }
    Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  }
  try {
    $lp = (Get-Content $leaderFile -Raw -ErrorAction SilentlyContinue)
    if ($lp) { $lp = $lp.Trim() }
    if ($lp -and $lp -ne [string]$PID) { Log ('taken over by pid ' + $lp + ', exit'); exit 0 }
  } catch { }

  $r = Test-Plugin
  if ($r.ok) {
    if ($fails -gt 0) { Log 'healthy again' }
    $fails = 0
    $recoveries = 0   # healthy: reset recovery budget
  } else {
    $fails = $fails + 1
    Log ('health fail ' + $fails + '/' + $FailThreshold + ' (' + $r.why + ')')
    if ($fails -ge $FailThreshold) {
      if ($recoveries -lt $maxRecover) {
        $recoveries = $recoveries + 1
        Log ('recovery ' + $recoveries + '/' + $maxRecover)
        Invoke-Recovery
        Start-Sleep -Seconds (15 * $recoveries)
      } else {
        Log 'recovery limit reached; probing only'
        Start-Sleep -Seconds 60
      }
      $fails = 0
    }
  }

  if ($Once) { break }
  Start-Sleep -Seconds $IntervalSec
}
