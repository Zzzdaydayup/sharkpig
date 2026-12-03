# pet-gate.ps1 —— 发布前一键门禁（白闪 / 时基 / 编排器 / 全量回归）
#
# 为什么单独有一条：`test/run.ps1` 是"真机 + 宿主 API"的回归，它需要 dsh web 在跑；
# 而白闪与时基这两类问题，恰恰是"代码全绿但看得见"的那种，必须用像素/字节证据钉住：
#   · tools/patch-client.mjs --check  → dsh-pet 客户端的「先加后撤」顺序不变式
#   · scripts/build-clip-catalog.mjs --check → 片段时长目录与 webm 实测一致
#   · scripts/flash-probe.mjs        → 真 Chromium 逐帧采样：空窗帧必须为 0
#   · npm test                       → 纯业务 + 适配层 + 宿主契约
#
# 用法：
#   powershell -File scripts/pet-gate.ps1                # 全跑（需要 dsh web 在 3080 且本机有 Chrome）
#   powershell -File scripts/pet-gate.ps1 -SkipChrome    # 跳过真机像素（离线/CI 用）
param(
  [switch]$SkipChrome,
  [string]$Chrome = '',
  [string]$Url = 'http://127.0.0.1:3080'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$failed = @()

function Step([string]$name, [scriptblock]$body) {
  Write-Host ""
  Write-Host ("── " + $name + " ──") -ForegroundColor Cyan
  try { & $body } catch {
    $script:failed += $name
    Write-Host ("  ✗ " + $_.Exception.Message) -ForegroundColor Red
  }
}

Step 'dsh-pet 客户端补丁（白闪顺序不变式）' {
  & node (Join-Path $root 'tools\patch-client.mjs') --check
  if ($LASTEXITCODE -ne 0) { $failed += 'patch-client'; Write-Host '  ✗ 补丁未就位或顺序不对（见上方提示）' -ForegroundColor Red }
}

Step '片段时长目录（与素材实测一致）' {
  & node (Join-Path $root 'scripts\build-clip-catalog.mjs') --check
  if ($LASTEXITCODE -ne 0) { $failed += 'clip-catalog'; Write-Host '  ✗ 素材变了但目录没重建' -ForegroundColor Red }
}

if (-not $SkipChrome) {
  Step '白闪像素门禁（真 Chromium 逐帧采样）' {
    $probeArgs = @((Join-Path $root 'scripts\flash-probe.mjs'), '--url', $Url)
    if ($Chrome) { $probeArgs += @('--chrome', $Chrome) }
    & node @probeArgs
    if ($LASTEXITCODE -ne 0) { $failed += 'flash-probe'; Write-Host '  ✗ 空窗帧不为 0（或有其它失败）' -ForegroundColor Red }
  }

  # 循环态是另一条路径：同一片段连续重投（昏迷/站岗）。它此前完全没有像素级验证，
  # 2026-12-03 的"循环中间有断层/白闪"就是从这条盲区溜过去的。
  # 拖拽是另一条会接管播放的路径（dsh-pet 自己处理拖拽/物理/位置），此前也没有像素级验证。
  Step '拖拽像素门禁（真拖一次，逐帧看空窗与播放进度）' {
    $dragArgs = @((Join-Path $root 'scripts\drag-probe.mjs'))
    if ($Chrome) { $dragArgs += @('--chrome', $Chrome) }
    & node @dragArgs
    if ($LASTEXITCODE -ne 0) { $failed += 'drag-probe'; Write-Host '  ✗ 拖拽期间出现空窗/拖影/视频冻结' -ForegroundColor Red }
  }

  Step '循环态像素门禁（同一片段连续重投）' {
    $loopArgs = @((Join-Path $root 'scripts\loop-probe.mjs'), '--seconds', '26')
    if ($Chrome) { $loopArgs += @('--chrome', $Chrome) }
    & node @loopArgs
    if ($LASTEXITCODE -ne 0) { $failed += 'loop-probe'; Write-Host '  ✗ 循环态有空窗/拖影/换层次数异常' -ForegroundColor Red }
  }
}

Step '时间线不变量（独立宿主，无需 DSH）' {
  & node (Join-Path $root 'scripts\director-timeline.mjs') --quick
  if ($LASTEXITCODE -ne 0) { $failed += 'director-timeline'; Write-Host '  ✗ 时间线不变量失败（见上方问题列表）' -ForegroundColor Red }
}

Step '全量回归（core + adapters + 宿主契约）' {
  Push-Location $root
  try {
    & npm test
    if ($LASTEXITCODE -ne 0) { $failed += 'npm-test'; Write-Host '  ✗ 回归失败' -ForegroundColor Red }
  } finally { Pop-Location }
}

Write-Host ""
if ($failed.Count -gt 0) {
  Write-Host ("✗ pet-gate 失败：" + ($failed -join '、')) -ForegroundColor Red
  exit 1
}
Write-Host '✓ pet-gate 全过（白闪 0 空窗 / 时基一致 / 回归全绿）' -ForegroundColor Green
exit 0
