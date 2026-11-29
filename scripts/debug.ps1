# debug.ps1 —— 客户端自检台：一条命令看全貌
#
# 用途（2026-11-28 定的）：查"喂食看不到 / toast 不弹 / 面板不响应"这类问题时，
# 不用再让用户开 F12 贴日志。这里一次打印：
#   · 服务端：相位 / 心情 / 数值 / 动作窗口 / 叠层计划 / 构建 hash
#   · 客户端：最后心跳距今多少秒、能力清单（= 浏览器跑的是哪一代 bundle）、轮询健康
#   · 最近事件：feed.result / fly.start / fly.end / toast / js-error
# 并把"浏览器上报的能力"和"仓库此刻的能力"逐条比对——不一致就是缓存或没部署。
#
# 用法：
#   powershell -File scripts\debug.ps1            # 文本视图 + 能力比对
#   powershell -File scripts\debug.ps1 -Json      # 原始 JSON
param(
  [string]$Base = 'http://127.0.0.1:3080',
  [switch]$Json
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$api = "$Base/sharkpig-games/debug/console"

try {
  $raw = (Invoke-WebRequest $api -UseBasicParsing -TimeoutSec 10).Content
} catch {
  Write-Host "✗ 取不到 $api" -ForegroundColor Red
  Write-Host "  插件没加载？先看 $Base/sharkpig-games/state" -ForegroundColor Yellow
  exit 1
}
$view = $raw | ConvertFrom-Json

if ($Json) {
  $raw
  exit 0
}

$text = (Invoke-WebRequest "${api}?format=text" -UseBasicParsing -TimeoutSec 10).Content
Write-Host $text

# —— 能力清单：浏览器上报 vs 仓库此刻 ——
$bootPath = Join-Path $root 'lib\client\parts\10-boot.js'
$repoCaps = @()
if (Test-Path $bootPath) {
  $boot = Get-Content $bootPath -Raw -Encoding UTF8
  $m = [regex]::Match($boot, 'const CLIENT_CAPS = \[([\s\S]*?)\];')
  if ($m.Success) {
    $repoCaps = [regex]::Matches($m.Groups[1].Value, "'([^']+)'") | ForEach-Object { $_.Groups[1].Value }
  }
}

Write-Host '== 版本对齐 =='
if (-not $view.client) {
  Write-Host '  ✗ 客户端没有上报心跳（这是默认行为，诊断开关没开）' -ForegroundColor Yellow
  Write-Host '    办法一：地址后加 ?spgdebug=1 再刷新，然后重跑本脚本' -ForegroundColor Yellow
  Write-Host '    办法二：node scripts\inspect.mjs --attach（用已开调试端口的 Chrome 直接看页面）' -ForegroundColor Yellow
} else {
  $browserCaps = @($view.client.caps)
  $missing = @($repoCaps | Where-Object { $browserCaps -notcontains $_ })
  $extra = @($browserCaps | Where-Object { $repoCaps -notcontains $_ })
  if (-not $missing -and -not $extra) {
    Write-Host ('  ✓ 浏览器与仓库一致（' + $browserCaps.Count + ' 条能力）') -ForegroundColor Green
  } else {
    if ($missing) {
      Write-Host ('  ✗ 浏览器缺少 ' + $missing.Count + ' 条能力：' + ($missing -join ', ')) -ForegroundColor Red
      Write-Host '    → 页面在跑旧 bundle：Ctrl+Shift+R（或确认 deploy 已经把 client.js 推上去了）' -ForegroundColor Yellow
    }
    if ($extra) {
      Write-Host ('  ! 浏览器多出 ' + $extra.Count + ' 条（仓库里没有，可能是未部署的实验版）：' + ($extra -join ', ')) -ForegroundColor Yellow
    }
  }
}

if ($view.client) {
  $ageMs = [double]$view.client.ageMs
  if ($ageMs -gt 15000) {
    Write-Host ('  ✗ 最后心跳在 ' + [math]::Round($ageMs / 1000) + ' 秒前：客户端可能已断连或标签页被挂起') -ForegroundColor Red
  }
}

# —— 失败事件的提示 ——
$bad = @($view.events | Where-Object { $_.kind -like 'js-*' -or ($_.kind -eq 'feed.result' -and $_.detail.ok -eq $false) -or $_.kind -eq 'fly.skip' })
if ($bad.Count) {
  Write-Host '== 值得注意 ==' -ForegroundColor Yellow
  foreach ($e in $bad | Select-Object -Last 8) {
    Write-Host ('  ' + $e.kind + '  ' + ($e.detail | ConvertTo-Json -Compress)) -ForegroundColor Yellow
  }
}
