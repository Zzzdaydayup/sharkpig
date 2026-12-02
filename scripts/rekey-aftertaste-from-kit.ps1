param(
  [string]$KitDir = $env:SHARKPIG_KIT_DIR,   # 素材母片目录：参数 > 环境变量 SHARKPIG_KIT_DIR
  [string]$Dir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'pet\鲨猪-animation'),
  [int]$Crf = 18,
  [switch]$AlsoInstall,   # 同时覆盖到本机已安装目录（旧文件按 install.ps1 的约定挪进 时间戳.bak 目录）
  [switch]$DryRun
)
# 从母片重做「吃什么-舔嘴回味-短」——「放桌上」吃完后播的那 2.8 秒回味片。
#
# 为什么单独有这个脚本（别再用"裁成品"的办法）：
#   2026-11-28 那版是拿成品 吃什么-舔嘴回味.webm 裁最后 2.8s 再编码做的。ffmpeg 解不出
#   VP9 的 alpha（解码器只给 yuv420p），编码器于是把 alpha 写成**整帧不透明的占位平面**：
#   文件上仍是 alpha_mode=1、ffprobe 全绿、播放也不报错，但在桌面上吃完东西后的最后
#   2.8 秒会露出一整块绿幕（2026-12-02 用户报的 bug）。
#   ⇒ 源必须是母片 mp4，重新走「scale + chromakey + despill → vp9 yuva420p」。
#   脚本末尾用 scripts/webm-alpha.mjs 复核 alpha 字节量：占位 alpha 直接判失败并删掉产物。
#
# 时长：母片 241 帧 @24fps（10.0417s），只要最后 68 帧 = 2.833s，
#       和 core/pose.js 的 DURATION_HINTS / routes.js 的回味窗口对齐（改了时长要同步改那两处）。
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib-ffmpeg.ps1')
$ff = Resolve-Ffmpeg
if (-not (Test-Path $ff)) { throw "ffmpeg not found: $ff" }
if (-not $KitDir) { throw ' 缺少母片目录：给 -KitDir，或设 SHARKPIG_KIT_DIR 指向 dsh-pet-kit\video' }

$NAME = '吃什么-舔嘴回味-短'
$SRC = Join-Path $KitDir '吃什么-舔嘴回味.mp4'
$OUT = Join-Path $Dir "$NAME.webm"
if (-not (Test-Path $SRC)) { throw "母片不存在：$SRC" }
if (-not (Test-Path $Dir)) { throw "素材目录不存在：$Dir" }

$TAIL_FRAMES = 68          # 2.833s @24fps
$MASTER_FRAMES = 241       # 母片 10.0417s @24fps
$SS = (($MASTER_FRAMES - $TAIL_FRAMES) / 24).ToString('0.######', [System.Globalization.CultureInfo]::InvariantCulture)

# 与 rekey-full-from-kit.ps1 同一套滤镜：先缩到 640x360 再抠，绿边最窄
$KEY = 'scale=640:360:flags=lanczos,chromakey=0x00FF00:0.28:0.04,despill=type=green:mix=1:expand=0.2'

Write-Host "master : $SRC"
Write-Host "tail   : -ss $SS  取 $TAIL_FRAMES 帧（$([math]::Round($TAIL_FRAMES / 24, 3))s）"
Write-Host "output : $OUT"
if ($DryRun) { Write-Host '  [dry] 不写文件'; exit 0 }

& $ff -y -hide_banner -loglevel error -ss $SS -i $SRC -frames:v $TAIL_FRAMES `
  -filter_complex "[0:v]$KEY,format=yuva420p[v]" -map '[v]' `
  -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf $Crf -auto-alt-ref 0 -an -r 24 $OUT
if (-not (Test-Path $OUT)) { throw "ffmpeg 没有产出文件：$OUT" }

# 门禁：结构对不算对，alpha 必须真有透明区（见文件头）
$scan = Join-Path $PSScriptRoot 'webm-alpha.mjs'
$probe = (& node $scan $OUT) | Out-String | ConvertFrom-Json
if ($probe.opaque) {
  Remove-Item $OUT -Force
  throw ("生成的片段没有真 alpha（$($probe.alphaFrames)/$($probe.frames) 帧、最大 alpha 仅 $($probe.alphaMax) 字节）→ 播放时会露绿幕，已删除产物")
}
if ($probe.frames -ne $TAIL_FRAMES) {
  throw ("帧数不对：期望 $TAIL_FRAMES，实际 $($probe.frames)（时长变了要同步 core/pose.js 与 routes.js 的窗口）")
}

$kb = [math]::Round((Get-Item $OUT).Length / 1kb)
Write-Host ("  OK  {0}  {1} KB  {2} 帧  alpha {3} 字节/帧（最大 {4}）" -f $NAME, $kb, $probe.frames, $probe.alphaBytesPerFrame, $probe.alphaMax) -ForegroundColor Green

if ($AlsoInstall) {
  $inst = Join-Path $env:USERPROFILE '.dsh\dsh-pet\pet\鲨猪-animation'
  if (-not (Test-Path $inst)) { throw "已安装素材目录不存在：$inst" }
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $bak = Join-Path (Split-Path $inst -Parent) "鲨猪-animation.bak-$stamp"
  New-Item -ItemType Directory -Force -Path $bak | Out-Null
  Move-Item (Join-Path $inst "$NAME.webm") (Join-Path $bak "$NAME.webm") -Force
  Copy-Item $OUT (Join-Path $inst "$NAME.webm") -Force
  Write-Host "  已覆盖安装目录（旧文件备份在 $bak）"
}
Write-Host ''
Write-Host '下一步：lib/pet.js 里 aftertasteUrl 的 ?v= +1 → deploy.ps1 → npm test'
