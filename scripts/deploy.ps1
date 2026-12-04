param(
  [string]$Profile = 'web',
  [switch]$NoReload,
  [switch]$AllowDirty,
  [string]$Api = 'http://127.0.0.1:3080/sharkpig-games'
)
# 部署：把仓库里的 lib/**.js 同步到 DSH profile 的 node_modules，再安全重载插件。
#
# 两条硬门禁（SPEC-C2）：
#   1) 语法：每个 .js 都必须能被 ESM 解析，否则中止（线上不动）
#   2) 自证：重载后从 /state.debug.build 读回「线上正在跑的源码 hash」，
#      必须等于仓库文件的 hash。不相等就说明"跑的不是这版代码"，直接回滚。
# 任何一步失败都自动回滚到部署前的版本，绝不把坏插件留在线上。
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

# ── 工作树必须干净（2026-12-03 事故：两个会话共用一个工作树，一次 deploy 把另一个会话
#    未提交的 WIP 直接推上了线，而且构建自证"通过"——因为自证比的是同一棵脏树。）
#    要部署成品：在干净的 worktree 里检出目标 commit 再跑；确实要部署脏树才加 -AllowDirty。
# 未跟踪的代码（lib/core/adapters 下）同样会进部署包，也要拦；design/docs 下的草稿不拦。
$porcelain = @(git -C $root status --porcelain --untracked-files=all 2>$null)
$dirty = @($porcelain | Where-Object { ($_ -notmatch '^\?\?') -or ($_ -match '^\?\? (lib|core|adapters)/') })
if ($dirty.Count -gt 0 -and -not $AllowDirty) {
  Write-Host "✗ 工作树有未提交改动，拒绝部署（避免把并行会话的 WIP 推上线）：" -ForegroundColor Red
  $dirty | Select-Object -First 10 | ForEach-Object { Write-Host ("    " + $_) }
  Write-Host "  确认要部署当前工作树：加 -AllowDirty；要部署成品请用干净 worktree 检出目标 commit。" -ForegroundColor Yellow
  exit 1
}
$dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
$pauseFile = Join-Path $dshHome 'dsh-pet\watchdog.pause'
# -Api：staging 用 3099 时，自证和 probe-http 都必须跟着走；默认仍是真机 3080。
$apiBase = if ($Api) { $Api.TrimEnd('/') } else { 'http://127.0.0.1:3080/sharkpig-games' }
$api = "$apiBase/state"
$probeBase = if ($apiBase -match '/sharkpig-games$') {
  $apiBase.Substring(0, $apiBase.Length - '/sharkpig-games'.Length)
} else {
  ([uri]$apiBase).GetLeftPart([System.UriPartial]::Authority)
}
New-Item -ItemType Directory -Force -Path (Split-Path $pauseFile) | Out-Null
Set-Content -Path $pauseFile -Value 'deploying' -Encoding ASCII

$target = Join-Path $dshHome "profiles\$Profile\node_modules\dsh-pet-games\lib"

if (-not (Test-Path $target)) {
  Write-Host "找不到目标目录：$target" -ForegroundColor Red
  Write-Host "先安装一次：dsh plugin --profile $Profile add file:$($root -replace '\\','/')" -ForegroundColor Yellow
  Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  exit 1
}

# ── junction 识别（T11）──────────────────────────────────────────────
# staging 用 junction 把 profile 指回仓库时，"复制到 profile"只是把仓库文件拷给自己，
# 快照/回滚也会变成同义反复。此时不假装部署：跳过复制/快照/回滚，改看 build id 与
# /state.debug.build 的 hash 是否等于仓库文件。
$pkgRoot = Split-Path $target -Parent
$repoRoot = (Get-Item -LiteralPath $root).FullName.TrimEnd('\')
$junctionToRepo = $false
$junctionTarget = ''
$pkgItem = $null
try {
  $pkgItem = Get-Item -LiteralPath $pkgRoot -Force -ErrorAction Stop
  if ($pkgItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint) {
    $rawTarget = @($pkgItem.Target)[0]
    if (-not $rawTarget) { $rawTarget = @($pkgItem.LinkTarget)[0] }
    if ($rawTarget) {
      $junctionTarget = [IO.Path]::GetFullPath([string]$rawTarget).TrimEnd('\')
      $junctionToRepo = ($junctionTarget -ieq $repoRoot)
    }
  }
} catch { }
if ($junctionToRepo) {
  Write-Host ("  ✓ profile 是 junction，无需复制；自证改用 build id（" + $junctionTarget + "）") -ForegroundColor Cyan
} elseif ($pkgItem -and ($pkgItem.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
  Write-Host ("  ! profile 是 junction 但指向 " + $junctionTarget + "（不是本仓库），按非 junction 处理") -ForegroundColor Yellow
}

# 需要同步的文件清单：lib/ 下所有 .js（模块拆分后不再只有 index/client 两个）
$files = @(Get-ChildItem (Join-Path $root 'lib') -File | Where-Object { $_.Extension -eq '.js' } | Sort-Object Name)
if ($files.Count -eq 0) {
  Write-Host "  ✗ lib/ 下没找到任何 .js" -ForegroundColor Red
  Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  exit 1
}
$names = $files | ForEach-Object { $_.Name }

# 纯业务层 core/ 一起部署：lib/*.js 以 ../core/ 引用它，漏了整插件起不来
$coreDir = Join-Path $root 'core'
$coreFiles = @()
if (Test-Path $coreDir) { $coreFiles = @(Get-ChildItem $coreDir -File | Where-Object { $_.Extension -eq '.js' } | Sort-Object Name) }
$coreNames = @($coreFiles | ForEach-Object { $_.Name })
$targetCore = Join-Path (Split-Path $target -Parent) 'core'

# 适配层 adapters/（含子目录，例如 adapters/dsh/routes.js）：lib/index.js 会 import 它
$adapterDir = Join-Path $root 'adapters'
$adapterFiles = @()
if (Test-Path $adapterDir) { $adapterFiles = @(Get-ChildItem $adapterDir -Recurse -File | Where-Object { $_.Extension -eq '.js' } | Sort-Object FullName) }
$targetAdapter = Join-Path (Split-Path $target -Parent) 'adapters'

# 角色档案等运行期配置：不拷就等于"线上用兜底/旧配置"，而构建自证看不出这一点
# （2026-12-03 的"点一下永远招手"就是这么来的）。这里跟着代码一起同步、一起自证。
$configDir = Join-Path $root 'config'
$configFiles = @()
if (Test-Path $configDir) { $configFiles = @(Get-ChildItem $configDir -File | Where-Object { $_.Extension -eq '.json' } | Sort-Object Name) }
$targetConfig = Join-Path (Split-Path $target -Parent) 'config'
# 硬前置：角色档案是插件运行所必需的（没有它就走 FALLBACK）。仓库里缺了它 = 不发布，
# 而不是"部署成功、线上静默降级"。
if (-not ($configFiles | Where-Object { $_.Name -eq 'character.json' })) {
  Write-Host "✗ 仓库缺少 config/character.json——角色档案是运行必需资源，拒绝部署" -ForegroundColor Red
  Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  exit 1
}

function Get-CodeHash([string]$path) {
  return (Get-FileHash -Path $path -Algorithm SHA256).Hash.ToLower().Substring(0, 16)
}

# 取"相对于 baseDir 的子路径"。不要直接 $fullName.Substring($baseDir.Length)：
# Get-ChildItem 返回的 FullName 与传进来的 baseDir 可能不是同一种写法（8.3 短路径 vs 长路径，
# 例如 $env:TEMP 是 C:\Users\ADMINI~1\… 而 FullName 是 C:\Users\Administrator\…），
# 长度一差就会从单词中间切开（实测切出 "pters\dsh\routes.js"），把文件拷到畸形路径上，
# 而回滚恰恰依赖这条路径 —— 那会让"回滚成功"变成假的。
function Get-RelPath([string]$baseDir, [string]$fullName) {
  $base = (Get-Item -LiteralPath $baseDir).FullName
  if ($fullName.StartsWith($base, [System.StringComparison]::OrdinalIgnoreCase)) {
    return $fullName.Substring($base.Length).TrimStart('\')
  }
  return (Split-Path $fullName -Leaf)
}

# ── 门禁 0：含中文的 .ps1 必须是 UTF-8 with BOM ──
# PowerShell 5.1 读无 BOM 的脚本会按 ANSI(GBK) 解码，中文变乱码后直接语法错误。
# 编辑工具保存时会静默丢 BOM，所以每次部署都查一遍。
$psFiles = @()
foreach ($d in @('scripts', 'test')) {
  $dir = Join-Path $root $d
  if (Test-Path $dir) { $psFiles += @(Get-ChildItem $dir -File -Filter *.ps1) }
}
$badBom = @()
foreach ($p in $psFiles) {
  $b = [System.IO.File]::ReadAllBytes($p.FullName)
  $hasBom = ($b.Length -ge 3 -and $b[0] -eq 0xEF -and $b[1] -eq 0xBB -and $b[2] -eq 0xBF)
  if ($hasBom) { continue }
  $hasNonAscii = $false
  foreach ($byte in $b) { if ($byte -gt 0x7F) { $hasNonAscii = $true; break } }
  if ($hasNonAscii) { $badBom += $p.Name }
}
if ($badBom.Count) {
  Write-Host ("  ✗ 这些脚本有中文但没有 UTF-8 BOM，PowerShell 5.1 会解析失败：" + ($badBom -join ', ')) -ForegroundColor Red
  Write-Host "    修复：以 UTF-8 with BOM 重新保存。" -ForegroundColor Red
  Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  exit 1
}
Write-Host "  ✓ BOM 检查通过" -ForegroundColor Green

# ── 门禁 0.5：客户端产物必须由 parts 生成 ──
# lib/client.js 是产物（lib/client/parts/*.js 按文件名序拼接），不是手写文件。
# 部署前重生成一遍：保证"线上跑的这份"永远等于 parts 里的源码，而不是某次手改后忘了重生成的旧产物。
# 生成脚本自己会用 vm.Script 把产物当脚本编译一遍，语法错在这里就停，线上不动。
$builder = Join-Path $root 'scripts\build-client.mjs'
if ($junctionToRepo) {
  # junction：仓库就是线上，重生成会直接改工作树。只做 --check，产物过期照样拦下。
  Write-Host "校验客户端产物（lib/client/parts → lib/client.js，junction 模式不重写）…" -ForegroundColor Cyan
} else {
  Write-Host "生成客户端产物（lib/client/parts → lib/client.js）…" -ForegroundColor Cyan
}
if (-not (Test-Path -LiteralPath $builder)) {
  Write-Host "  ✗ 找不到 scripts\build-client.mjs，无法确认 lib/client.js 与 parts 一致" -ForegroundColor Red
  Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  exit 1
}
if ($junctionToRepo) { & node $builder --check } else { & node $builder }
if ($LASTEXITCODE -ne 0) {
  Write-Host "  ✗ parts → lib/client.js 产物不一致/生成失败，已中止部署（线上版本未改动）" -ForegroundColor Red
  Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
  exit 1
}

# ── 门禁 0.6：build id 自证（T7/T11）──
# junction 下"线上=仓库"是路径事实，不是版本事实：必须证明 lib/client-build.json 的
# fileSha256 就是当前 lib/client.js 的 sha256，否则 bundle 与元数据对不上。
$buildMeta = Join-Path $root 'lib\client-build.json'
if (Test-Path -LiteralPath $buildMeta) {
  try {
    $meta = Get-Content $buildMeta -Raw -Encoding UTF8 | ConvertFrom-Json
    $clientFile = Join-Path $root 'lib\client.js'
    $clientSha = (Get-FileHash -Path $clientFile -Algorithm SHA256).Hash.ToLower()
    $metaId = [string]$meta.id
    $metaSha = ([string]$meta.fileSha256).ToLower()
    $metaOk = ($metaId -ne '') -and ($metaSha -ne '') -and ($metaSha -eq $clientSha)
    if ($metaOk) {
      Write-Host ("  ✓ build id 自证：id=" + $metaId + "  fileSha256=" + $clientSha.Substring(0, 16) + "…（与 lib/client.js 一致）") -ForegroundColor Green
    } else {
      Write-Host ("  ✗ build id 自证失败：client-build.json id=" + $metaId + " fileSha256=" + $metaSha + "，实际 sha256=" + $clientSha) -ForegroundColor Red
      Write-Host "    修复：node scripts/build-client.mjs（重新生成产物与 lib/client-build.json）" -ForegroundColor Yellow
      Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
      exit 1
    }
  } catch {
    Write-Host ("  ✗ 读不了 lib/client-build.json：" + $_.Exception.Message.Split("`n")[0]) -ForegroundColor Red
    Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
    exit 1
  }
} else {
  Write-Host "  · 没有 lib/client-build.json（T7 未上线），跳过 build id 自证；/state.debug.build 的 hash 比对照常" -ForegroundColor DarkGray
}

# ── 门禁 1：新代码必须能被 ESM 解析 ──
Write-Host "语法门禁（ESM 解析）… $($names -join ', ')" -ForegroundColor Cyan
foreach ($f in $files) {
  $checkFile = Join-Path $env:TEMP ("dsh-pet-games-check-" + [guid]::NewGuid().ToString('N') + ".mjs")
  Copy-Item $f.FullName $checkFile -Force
  $checkOk = $false
  try {
    & node --check $checkFile 2>&1 | Out-Null
    $checkOk = ($LASTEXITCODE -eq 0)
  } catch { $checkOk = $false }
  Remove-Item $checkFile -Force -ErrorAction SilentlyContinue
  if (-not $checkOk) {
    Write-Host ("  ✗ " + $f.Name + " 无法解析，已中止部署（线上版本未改动）") -ForegroundColor Red
    Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
    exit 1
  }
  Write-Host ("  " + $f.Name + "  语法 OK") -ForegroundColor Green
}

function Restore-Previous {
  if ($junctionToRepo) {
    Write-Host "  junction 模式：线上就是仓库，没有可回滚的副本（也无需回滚）" -ForegroundColor Yellow
    return
  }
  if (-not $goodDir) { Write-Host "  没有可用回滚快照" -ForegroundColor Red; return }
  Write-Host "  回滚到部署前版本…" -ForegroundColor Yellow
  foreach ($f in (Get-ChildItem $goodDir -File -Filter *.js)) {
    Copy-Item $f.FullName (Join-Path $target $f.Name) -Force
  }
  $goodCore = Join-Path $goodDir 'core'
  if (Test-Path $goodCore) {
    New-Item -ItemType Directory -Force -Path $targetCore | Out-Null
    foreach ($f in (Get-ChildItem $goodCore -File -Filter *.js)) {
      Copy-Item $f.FullName (Join-Path $targetCore $f.Name) -Force
    }
  }
  $goodConfig = Join-Path $goodDir 'config'
  if (Test-Path $goodConfig) {
    New-Item -ItemType Directory -Force -Path $targetConfig | Out-Null
    Get-ChildItem $goodConfig -File -Filter *.json | ForEach-Object { Copy-Item $_.FullName (Join-Path $targetConfig $_.Name) -Force }
  }
  $goodAdapter = Join-Path $goodDir 'adapters'
  if (Test-Path $goodAdapter) {
    Get-ChildItem $goodAdapter -Recurse -File -Filter *.js | ForEach-Object {
      $rel = Get-RelPath $goodAdapter $_.FullName
      $dst = Join-Path $targetAdapter $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
      Copy-Item $_.FullName $dst -Force
    }
  }
  try { & (Join-Path $root 'scripts\reload.ps1') | Out-Null } catch { }
  Write-Host "  已回滚（线上恢复为部署前版本）" -ForegroundColor Yellow
}

$localHash = @{}
if ($junctionToRepo) {
  # 线上就是仓库：只算 hash 供后面 /state 自证，不复制、不快照、不回滚。
  Write-Host ("junction 模式：跳过 Copy-Item/快照/回滚（线上=仓库 " + $repoRoot + "）") -ForegroundColor Cyan
  foreach ($f in $files) { $localHash[$f.Name] = Get-CodeHash $f.FullName }
  foreach ($f in $coreFiles) { $localHash['core/' + $f.Name] = Get-CodeHash $f.FullName }
  foreach ($f in $adapterFiles) { $localHash[$f.Name] = Get-CodeHash $f.FullName }
  foreach ($f in $configFiles) { $localHash['config/' + $f.Name] = Get-CodeHash $f.FullName }
} else {
Write-Host "部署 lib/ → $target" -ForegroundColor Cyan
# 覆盖前先给"当前线上（最后已知可用）"打快照，失败时按它整体回滚
$goodRoot = Join-Path $dshHome 'dsh-pet\plugin-good'
$goodDir = $null
if (Test-Path $target) {
  $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
  $goodDir = Join-Path $goodRoot $stamp
  New-Item -ItemType Directory -Force -Path $goodDir | Out-Null
  foreach ($n in $names) {
    $src = Join-Path $target $n
    if (Test-Path $src) { Copy-Item $src (Join-Path $goodDir $n) -Force }
  }
  $goodCore = Join-Path $goodDir 'core'
  New-Item -ItemType Directory -Force -Path $goodCore | Out-Null
  foreach ($n in $coreNames) {
    $src = Join-Path $targetCore $n
    if (Test-Path $src) { Copy-Item $src (Join-Path $goodCore $n) -Force }
  }
  # 适配层也必须快照：adapters/ 是在下面才被覆盖的，漏了它就会出现「lib/core 回滚了、
  # 而坏掉的 adapters 留在线上」—— 2026-11-28 的 /backup/restore 恒定 500 就是这一类的后果：
  # 回滚提示写着"已恢复为部署前版本"，而真正坏掉的那个文件根本没被还原。
  $goodConfig = Join-Path $goodDir 'config'
  if (Test-Path $targetConfig) {
    New-Item -ItemType Directory -Force -Path $goodConfig | Out-Null
    Get-ChildItem $targetConfig -File -Filter *.json | ForEach-Object { Copy-Item $_.FullName (Join-Path $goodConfig $_.Name) -Force }
  }
  $goodAdapter = Join-Path $goodDir 'adapters'
  if (Test-Path $targetAdapter) {
    Get-ChildItem $targetAdapter -Recurse -File | Where-Object { $_.Extension -eq '.js' } | ForEach-Object {
      $rel = Get-RelPath $targetAdapter $_.FullName
      $dst = Join-Path $goodAdapter $rel
      New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
      Copy-Item $_.FullName $dst -Force
    }
  }
  $all = Get-ChildItem $goodRoot -Directory | Sort-Object Name -Descending
  if ($all.Count -gt 5) { $all | Select-Object -Skip 5 | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue } }
}

foreach ($f in $files) {
  Copy-Item $f.FullName (Join-Path $target $f.Name) -Force
  $want = Get-CodeHash $f.FullName
  $got = Get-CodeHash (Join-Path $target $f.Name)
  $ok = ($want -eq $got)
  $localHash[$f.Name] = $want
  Write-Host ("  " + $f.Name + "  " + $(if ($ok) { 'OK' } else { '失败' })) -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
  if (-not $ok) { Restore-Previous; Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue; exit 1 }
}

if ($coreFiles.Count -gt 0) {
  New-Item -ItemType Directory -Force -Path $targetCore | Out-Null
  foreach ($f in $coreFiles) {
    Copy-Item $f.FullName (Join-Path $targetCore $f.Name) -Force
    $want = Get-CodeHash $f.FullName
    $got = Get-CodeHash (Join-Path $targetCore $f.Name)
    # 键带目录：core/pose.js 与 lib/pose.js 同名，只用 basename 会互相覆盖，自证会对错行
    $localHash[('core/' + $f.Name)] = $want
    $ok = ($want -eq $got)
    Write-Host ("  core/" + $f.Name + "  " + $(if ($ok) { 'OK' } else { '失败' })) -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
    if (-not $ok) { Restore-Previous; Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue; exit 1 }
  }
}

if ($adapterFiles.Count -gt 0) {
  foreach ($f in $adapterFiles) {
    $rel = Get-RelPath $adapterDir $f.FullName
    $dest = Join-Path $targetAdapter $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dest -Parent) | Out-Null
    Copy-Item $f.FullName $dest -Force
    $want = Get-CodeHash $f.FullName
    $got = Get-CodeHash $dest
    $localHash[$f.Name] = $want
    $ok = ($want -eq $got)
    Write-Host ("  adapters/" + ($rel -replace '\\', '/') + "  " + $(if ($ok) { 'OK' } else { '失败' })) -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
    if (-not $ok) { Restore-Previous; Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue; exit 1 }
  }
}

if ($configFiles.Count -gt 0) {
  New-Item -ItemType Directory -Force -Path $targetConfig | Out-Null
  foreach ($f in $configFiles) {
    Copy-Item $f.FullName (Join-Path $targetConfig $f.Name) -Force
    $want = Get-CodeHash $f.FullName
    $got = Get-CodeHash (Join-Path $targetConfig $f.Name)
    $localHash[('config/' + $f.Name)] = $want
    $ok = ($want -eq $got)
    Write-Host ("  config/" + $f.Name + "  " + $(if ($ok) { 'OK' } else { '失败' })) -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
    if (-not $ok) { Restore-Previous; Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue; exit 1 }
  }
}
}

# junction 模式下没有"复制"这个动作，但自证仍然必须做：即使 -NoReload，也要对当前
# 进程核对 build hash 并跑 probe-http（否则 junction 的 deploy 等于什么都没验）。
$runVerify = (-not $NoReload) -or $junctionToRepo
if ($runVerify) {
  $reloadOk = $true
  if (-not $NoReload) {
    Write-Host "重载插件（约 13 秒）…" -ForegroundColor Cyan
    try { & (Join-Path $root 'scripts\reload.ps1') } catch { $reloadOk = $false }
    if ($LASTEXITCODE -ne 0) { $reloadOk = $false }
  } else {
    Write-Host "junction + -NoReload：跳过重载，直接对当前进程做 build 自证 + probe-http" -ForegroundColor DarkGray
  }

  # ── 门禁 2a：重载后接口必须活着 ──
  $alive = $false
  $body = $null
  for ($i = 0; $i -lt 10; $i++) {
    try {
      $r = Invoke-WebRequest $api -UseBasicParsing -TimeoutSec 4
      if ($r.StatusCode -eq 200) { $alive = $true; $body = $r.Content | ConvertFrom-Json; break }
    } catch { }
    Start-Sleep -Seconds 2
  }
  # ── 门禁 2b：线上自报的源码 hash 必须等于仓库 hash（SPEC-C2） ──
  $sameBuild = $false
  if ($alive -and $body.debug -and $body.debug.build) {
    $bIndex = $body.debug.build.index.hash
    $bClient = $body.debug.build.client.hash
    $sameBuild = ($bIndex -eq $localHash['index.js']) -and ($bClient -eq $localHash['client.js'])
    Write-Host ("  线上 hash: index=" + $bIndex + " client=" + $bClient) -ForegroundColor DarkGray
    Write-Host ("  仓库 hash: index=" + $localHash['index.js'] + " client=" + $localHash['client.js']) -ForegroundColor DarkGray
  }
  # ── 门禁 2c：拆分出去的宿主模块也必须一致（否则"改了 pet.js 却没换上去"查不出来）──
  $modBad = @()
  if ($alive -and $body.debug -and $body.debug.build -and $body.debug.build.modules) {
    foreach ($prop in $body.debug.build.modules.PSObject.Properties) {
      $localWant = $localHash[$prop.Name]
      if ($localWant -and $prop.Value -ne $localWant) { $modBad += ($prop.Name + " live=" + $prop.Value + " repo=" + $localWant) }
    }
  } else {
    $modBad += '线上没有 debug.build.modules（老版本？）'
  }
  # ── 门禁 2c2：角色档案必须真的被读到（不是兜底、hash 与仓库一致）──
  # "配置没同步 → 静默走 FALLBACK" 这种事，模块 hash 永远查不出来。
  $charBad = @()
  if ($alive -and $body.debug -and $body.debug.build -and $body.debug.build.character) {
    $ch = $body.debug.build.character
    $wantCh = $localHash['config/character.json']
    if (-not $ch.present) { $charBad += '线上 config/character.json 不存在（会静默走兜底）' }
    if ($ch.fallback) { $charBad += ('角色档案走了 FALLBACK；stamp=' + ($ch | ConvertTo-Json -Compress)) }
    if ($wantCh -and $ch.hash -ne $wantCh) { $charBad += ('character.json live=' + $ch.hash + ' repo=' + $wantCh) }
  } else {
    $charBad += '线上没有 debug.build.character（老版本？）'
  }
  if ($charBad.Count -gt 0) {
    foreach ($m in $charBad) { Write-Host ("  ✗ 角色档案不一致：" + $m) -ForegroundColor Red }
    $sameBuild = $false
  }

  if ($modBad.Count -gt 0) {
    foreach ($m in $modBad) { Write-Host ("  ✗ 模块不一致：" + $m) -ForegroundColor Red }
    $sameBuild = $false
  }
  $verifyOk = $reloadOk -and $alive -and $sameBuild
  if (-not $verifyOk) {
    if ($junctionToRepo) {
      Write-Host "  ✗ 部署后校验失败（junction 模式：线上就是仓库，没有可回滚副本）" -ForegroundColor Red
    } else {
      Write-Host "  ✗ 部署后校验失败，自动回滚" -ForegroundColor Red
    }
    if (-not $alive) { Write-Host "    原因：重载后 /state 不可达" -ForegroundColor Red }
    elseif (-not $sameBuild) { Write-Host "    原因：线上跑的不是仓库这版（hash 不一致）" -ForegroundColor Red }
    if (-not $junctionToRepo) {
      Restore-Previous
      Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
      exit 1
    }
    # junction：hash 不一致通常是 staging 还没重载。仍然跑 probe-http，留下路由证据；
    # 最后统一 exit 1，不把"探针跑了"说成"部署验证通过"。
    Write-Host "  junction 模式：继续跑 probe-http（本次自证不通过，退出码仍为 1）" -ForegroundColor Yellow
  } else {
    Write-Host "  ✓ 接口健康 + 构建 hash 一致" -ForegroundColor Green
  }

  # ── 门禁 2d：路由/静态资源契约（probe-http）──
  # 为什么必须在这里：hash 自证只证明"线上跑的是这版代码"，不证明"这版代码是可用的"。
  # 2026-11-28 的实例——routes.js 少了三个 node: 内置函数的 import，/state 健康、hash 完全一致，
  # 而 /backup/restore 一调用就 500。只验 /state 的门禁对这类事故是全盲的。
  Write-Host "路由契约探针（probe-http）…" -ForegroundColor Cyan
  $probeOk = $true
  try {
    & node (Join-Path $root 'scripts\probe-http.mjs') --base $probeBase
    $probeOk = ($LASTEXITCODE -eq 0)
  } catch { $probeOk = $false }
  if (-not $probeOk) {
    Write-Host "  ✗ 路由契约探针未通过，自动回滚" -ForegroundColor Red
    Restore-Previous
    Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
    exit 1
  }
  Write-Host "  ✓ 路由契约全过" -ForegroundColor Green
  if (-not $verifyOk) {
    Restore-Previous
    Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
    exit 1
  }
}

Remove-Item $pauseFile -Force -ErrorAction SilentlyContinue
Write-Host ""
if ($NoReload) {
  if ($junctionToRepo) {
    Write-Host "junction 模式：没有复制文件；已跑语法门禁 + build id 自证 + probe-http（未重载，线上仍是当前进程）。" -ForegroundColor Yellow
  } else {
    # 以前这里是"完成。请刷新页面"——但 -NoReload 只复制文件，既不重载也没跑任何校验，
    # 线上仍在跑旧代码。把"没验证"说成"完成"正是这类门禁最容易骗人的地方。
    Write-Host "只复制了文件：**没有重载，也没有跑任何校验**。线上仍在跑旧代码，本次没有证明新代码可用。" -ForegroundColor Yellow
    Write-Host "要验证请重跑一次不带 -NoReload 的 deploy。"
  }
} else {
  Write-Host "完成。请在浏览器里按 Ctrl+Shift+R 强制刷新页面（客户端脚本有缓存）。" -ForegroundColor Yellow
}
