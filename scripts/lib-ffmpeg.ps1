# ffmpeg 解析（被素材脚本 dot-source）
#
# 顺序：环境变量 FFMPEG_PATH -> PATH 里的 ffmpeg -> 报错。
# 这样脚本不绑定某台机器的安装位置：新机器装上 ffmpeg 或设一个变量就行。
function Resolve-Ffmpeg {
  if ($env:FFMPEG_PATH) {
    if (Test-Path $env:FFMPEG_PATH) { return $env:FFMPEG_PATH }
    throw ("FFMPEG_PATH 指向的文件不存在：" + $env:FFMPEG_PATH)
  }
  $cmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  throw ' 找不到 ffmpeg：请安装并加入 PATH，或设置 FFMPEG_PATH 指向 ffmpeg 可执行文件'
}
