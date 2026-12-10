# 本机一键启动（freebie-radar-plus）：Docker 里跑站点，AI 由 Claude 应用的定时任务完成，不需要任何 API Key。说明见 docs\local-ai.md。
#
#   powershell -ExecutionPolicy Bypass -File scripts\start-local.ps1 [-InstanceDir <放 .env 和 docker-compose.yml 的目录>]
#
# 做三件事：
#   1. 确认 .env 里有定时任务用的审核口令（没有就生成并写入），并去掉 AI_API_KEY；同时写好本机的 review.env
#   2. 生成定时任务的提示词（已有的不动）
#   3. docker compose up -d
#
# 重复执行是安全的。
# 另一种可选方式是「命令行的 Claude Code 实时审」：加 -WithBridge 会额外配置并启动桥接程序 bridge\claude-bridge.mjs，
# 之后在网页「AI 引擎」里切换；停掉桥接用 -StopBridge。
param(
  [string]$InstanceDir = (Split-Path -Parent $PSScriptRoot),
  [switch]$WithBridge,
  [switch]$StopBridge
)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$InstanceDir = (Resolve-Path $InstanceDir).Path
$envFile = Join-Path $InstanceDir ".env"
$bridgeScript = Join-Path $repo "bridge\claude-bridge.mjs"

function Get-EnvValue([string]$name) {
  if (-not (Test-Path $envFile)) { return "" }
  $line = Get-Content $envFile -Encoding UTF8 | Where-Object { $_ -match "^\s*$name=" } | Select-Object -Last 1
  if ($line) { return ($line -replace "^\s*$name=", "").Trim() }
  return ""
}

function Get-BridgeProcess {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains("claude-bridge.mjs") }
}

if ($StopBridge) {
  $running = @(Get-BridgeProcess)
  foreach ($p in $running) { Stop-Process -Id $p.ProcessId -Force }
  "stopped $($running.Count) bridge process(es)"
  exit 0
}

if ($WithBridge -and -not (Get-Command claude -ErrorAction SilentlyContinue)) { throw "找不到 claude 命令：请先安装并登录 Claude Code" }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "找不到 node 命令：取审脚本需要 Node 20.12 及以上" }
if (-not (Test-Path $envFile)) { New-Item -ItemType File -Path $envFile | Out-Null }

# ---- 1. .env ----
$port = Get-EnvValue "PLUS_AI_BRIDGE_PORT"
if (-not $port) { $port = "8791" }
$add = @()
$bridgeAdded = 0
if ($WithBridge) {
  if (-not (Get-EnvValue "PLUS_AI_BRIDGE_TOKEN")) {
    $bytes = New-Object byte[] 24
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $token = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_").TrimEnd("=")
    $add += "PLUS_AI_BRIDGE_TOKEN=$token"
  }
  if (-not (Get-EnvValue "PLUS_AI_BRIDGE_URL")) { $add += "PLUS_AI_BRIDGE_URL=http://host.docker.internal:$port" }
  if (-not (Get-EnvValue "PLUS_AI_BRIDGE_MODEL")) { $add += "PLUS_AI_BRIDGE_MODEL=sonnet" }
  $bridgeAdded = $add.Count
}
# Claude 应用定时任务方式用的口令（只能取待审条目、写回判定）
$reviewToken = Get-EnvValue "PLUS_REVIEW_TOKEN"
if (-not $reviewToken) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $reviewToken = [Convert]::ToBase64String($bytes).Replace("+", "-").Replace("/", "_").TrimEnd("=")
  $add += "PLUS_REVIEW_TOKEN=$reviewToken"
}
$lines = @(Get-Content $envFile -Encoding UTF8)
# 不再使用服务商的密钥：从 .env 里去掉（库里存的那份由站点启动时清除）
$kept = @($lines | Where-Object { $_ -notmatch "^\s*AI_(API_KEY|BASE_URL|MODEL|PROTOCOL)=." })
$removed = $lines.Count - $kept.Count
if ($add.Count -or $removed) {
  if ($add.Count) { $kept += ""; $kept += "# ---- AI 走本机的 Claude（scripts/start-local.ps1 生成）----"; $kept += $add }
  # 不带 BOM 的 UTF-8：带 BOM 时第一行的变量名会被 docker compose 读错
  [System.IO.File]::WriteAllLines($envFile, $kept, (New-Object System.Text.UTF8Encoding($false)))
  ".env: added $($add.Count) line(s), removed $removed provider key line(s)"
}

# 定时任务里的会话通过 scripts\review-local.mjs 读这个文件（放在用户目录下，不进仓库）
$sitePort = Get-EnvValue "PORT"
if (-not $sitePort) { $sitePort = "8788" }
$confDir = Join-Path $env:USERPROFILE ".config\freebie-radar"
New-Item -ItemType Directory -Force -Path $confDir | Out-Null
[System.IO.File]::WriteAllLines((Join-Path $confDir "review.env"), @("RADAR_URL=http://127.0.0.1:$sitePort", "RADAR_REVIEW_TOKEN=$reviewToken"), (New-Object System.Text.UTF8Encoding($false)))

# ---- 2. 定时任务的提示词 ----
node (Join-Path $repo "scripts\review-app-task.mjs") | Select-Object -First 1

# ---- 2b. 桥接（可选）----
$healthy = $false
if ($WithBridge) { try { $healthy = (Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 3).ok } catch { } }
if (-not $WithBridge) {
  # 没要求桥接：不启动，也不动已经在跑的
} elseif ($healthy -and ($bridgeAdded -eq 0)) {
  "bridge: already running on 127.0.0.1:$port"
} else {
  foreach ($p in @(Get-BridgeProcess)) { Stop-Process -Id $p.ProcessId -Force }
  $logDir = Join-Path $InstanceDir "logs"
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $log = Join-Path $logDir "claude-bridge.log"
  $node = (Get-Command node).Source
  $claude = (Get-Command claude).Source
  # 用 WMI 启动：进程不挂在当前终端下，关掉这个窗口桥接也不会跟着退出
  $cmd = "cmd.exe /c `"set `"CLAUDE_BIN=$claude`"&& `"$node`" `"$bridgeScript`" --env `"$envFile`" >> `"$log`" 2>&1`""
  $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd; CurrentDirectory = $InstanceDir }
  if ($r.ReturnValue -ne 0) { throw "启动桥接失败（返回码 $($r.ReturnValue)）" }
  $healthy = $false
  foreach ($i in 1..15) {
    Start-Sleep -Seconds 1
    try { $healthy = (Invoke-RestMethod -Uri "http://127.0.0.1:$port/health" -TimeoutSec 2).ok } catch { }
    if ($healthy) { break }
  }
  if (-not $healthy) { throw "桥接没有起来，看日志：$log" }
  "bridge: started on 127.0.0.1:$port (log: $log)"
}

# ---- 3. Docker ----
Push-Location $InstanceDir
try {
  docker compose up -d --no-build
  if ($LASTEXITCODE -ne 0) { throw "docker compose up 失败（Docker Desktop 开着吗？）" }
} finally { Pop-Location }
"done. open http://127.0.0.1:8788"
