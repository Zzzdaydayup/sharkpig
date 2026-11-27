# DSH_HOME 安全守卫（事故 2026-11-27 之后新增）
#
# 事故事实：一个探针脚本把 DSH_HOME 算成了 %USERPROFILE%（少了一层 `.dsh`），
# 于是它一边把存档写到 ~\dsh-pet，一边在退出时把真实的 ~/.dsh 整个删掉——
# 367 轮会话、workspace 索引、已安装插件、角色包全部消失。
# 完整复盘见 docs/INCIDENT-2026-11-27.md。
#
# 用这个文件里的函数取 home，不要再自己写 `$env:DSH_HOME ?? "$env:USERPROFILE\.dsh"`。

function Get-DshHomePath {
  param([string]$Override)
  $h = if ($Override) { $Override }
       elseif ($env:DSH_HOME) { $env:DSH_HOME }
       else { Join-Path $env:USERPROFILE '.dsh' }
  return [IO.Path]::GetFullPath($h).TrimEnd('\')
}

<#
.SYNOPSIS
  取 DSH_HOME，并在它看起来不像 DSH_HOME 时直接失败。
.DESCRIPTION
  只接受两种结果：`%USERPROFILE%\.dsh`，或显式传入的沙箱目录（必须带 .spg-sandbox 标记）。
  不接受 `%USERPROFILE%` 本身——那正是 2026-11-27 事故的形态。
#>
function Assert-DshHomeSafe {
  param(
    [string]$Path,
    [string]$Who = 'script'
  )
  $p = [IO.Path]::GetFullPath($Path).TrimEnd('\')
  $userHome = [IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\')
  $realHome = Join-Path $userHome '.dsh'

  if ($p -ieq $userHome) {
    throw "[$Who] 拒绝执行：DSH_HOME=$p 等于用户主目录（少了一层 .dsh）。这是 2026-11-27 删库事故的同款路径错误，见 docs/INCIDENT-2026-11-27.md"
  }
  if ($p -ieq $realHome) { return $p }
  if (-not (Test-Path (Join-Path $p '.spg-sandbox'))) {
    throw "[$Who] 拒绝执行：DSH_HOME=$p 既不是 $realHome，也不是带 .spg-sandbox 标记的沙箱。测试请用 New-SandboxDshHome"
  }
  return $p
}

<#
.SYNOPSIS
  建一个临时 DSH_HOME 沙箱，并写入 .spg-sandbox 标记（删除时的唯一凭据）。
#>
function New-SandboxDshHome {
  param([string]$Prefix = 'spg-home')
  $dir = Join-Path $env:TEMP ($Prefix + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  Set-Content -Path (Join-Path $dir '.spg-sandbox') -Value 'sandbox; safe to delete' -Encoding ASCII
  return $dir
}

<#
.SYNOPSIS
  删沙箱。三重保险：必须在 %TEMP% 下、必须有 .spg-sandbox 标记、不能是真实 home。
#>
function Remove-SandboxDshHome {
  param([string]$Path)
  if (-not $Path) { return }
  $p = [IO.Path]::GetFullPath($Path).TrimEnd('\')
  $tmp = [IO.Path]::GetFullPath($env:TEMP).TrimEnd('\')
  $realHome = Join-Path ([IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\')) '.dsh'

  if ($p -ieq $realHome) { throw "[remove-sandbox] 拒绝：这是真实 DSH_HOME（$p）" }
  if (-not $p.StartsWith($tmp, [StringComparison]::OrdinalIgnoreCase)) {
    throw "[remove-sandbox] 拒绝：$p 不在 %TEMP% 下"
  }
  if (-not (Test-Path (Join-Path $p '.spg-sandbox'))) {
    throw "[remove-sandbox] 拒绝：$p 没有 .spg-sandbox 标记（不是本项目建的沙箱）"
  }
  Remove-Item -LiteralPath $p -Recurse -Force
}

<#
.SYNOPSIS
  递归删除前的最后一道闸：只允许删沙箱。
  任何“清理/回滚/还原”代码如果要删目录，必须走这里。
#>
function Assert-Deletable {
  param([string]$Path, [string]$Who = 'script')
  $p = [IO.Path]::GetFullPath($Path).TrimEnd('\')
  $userHome = [IO.Path]::GetFullPath($env:USERPROFILE).TrimEnd('\')
  $realHome = Join-Path $userHome '.dsh'
  if ($p -ieq $userHome -or $p -ieq $realHome -or $p.StartsWith($realHome + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "[$Who] 拒绝递归删除 $p：这是 DSH 的用户数据根（会话、存档、插件都在这里）。见 docs/INCIDENT-2026-11-27.md"
  }
}
