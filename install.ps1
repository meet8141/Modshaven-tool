$ErrorActionPreference = "Stop"

$RepoUrl = if ($env:MODSHAVEN_REPO_URL) { $env:MODSHAVEN_REPO_URL } else { "https://github.com/meet8141/Modshaven-tool.git" }
$Branch = if ($env:MODSHAVEN_BRANCH) { $env:MODSHAVEN_BRANCH } else { "main" }
$InstallDir = if ($env:INSTALL_DIR) { $env:INSTALL_DIR } else { Join-Path $env:USERPROFILE "Modshaven-tool" }
$Port = if ($env:PORT) { $env:PORT } else { "3000" }

function Write-Info($Message) {
  Write-Host "[modshaven] $Message" -ForegroundColor Cyan
}

function Write-Warn($Message) {
  Write-Host "[modshaven] $Message" -ForegroundColor Yellow
}

function Assert-Command($Name) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Missing required command: $Name. Please install $Name and re-run."
  }
}

Assert-Command "git"
Assert-Command "node"
Assert-Command "npm"

$NodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($NodeMajor -lt 20) {
  throw "Node.js >= 20 is required (found v$(node -v))."
}

if (Test-Path (Join-Path $InstallDir ".git")) {
  Write-Info "Updating existing installation in $InstallDir..."
  git -C $InstallDir fetch origin $Branch
  git -C $InstallDir checkout $Branch
  git -C $InstallDir pull --ff-only origin $Branch
} else {
  Write-Info "Cloning repository into $InstallDir..."
  git clone --branch $Branch --depth 1 $RepoUrl $InstallDir
}

Set-Location $InstallDir

function Get-DetectedModsDir {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "BeamNG.drive\current\mods"),
    (Join-Path $env:LOCALAPPDATA "BeamNG.drive\latest\mods"),
    (Join-Path $env:LOCALAPPDATA "BeamNG.drive\mods")
  )
  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) {
      return $candidate
    }
  }
  return (Join-Path $env:LOCALAPPDATA "BeamNG.drive\current\mods")
}

$EnvPath = Join-Path $InstallDir ".env"
if (-not (Test-Path $EnvPath)) {
  Write-Info "Creating .env from .env.example..."
  Copy-Item (Join-Path $InstallDir ".env.example") $EnvPath
  $DetectedModsDir = Get-DetectedModsDir
  $EnvContent = Get-Content $EnvPath -Raw
  $EnvContent = $EnvContent -replace "(?m)^MODS_DIR=.*$", ("MODS_DIR=" + $DetectedModsDir)
  $OverrideKeys = @(
    "MONGODB_URI",
    "MONGODB_DB",
    "UPLOAD_R2_ENDPOINT",
    "UPLOAD_R2_ACCESS_KEY_ID",
    "UPLOAD_R2_SECRET_ACCESS_KEY",
    "UPLOAD_R2_BUCKET_NAME",
    "UPLOAD_R2_PUBLIC_URL",
    "VIRUSTOTAL_API_KEY"
  )
  foreach ($key in $OverrideKeys) {
    $val = [Environment]::GetEnvironmentVariable($key)
    if ($val) {
      if ($EnvContent -match "(?m)^$key=") {
        $EnvContent = $EnvContent -replace "(?m)^$key=.*$", ($key + "=" + $val)
      } else {
        $EnvContent += "`n$key=$val"
      }
    }
  }
  Set-Content -Path $EnvPath -Value $EnvContent -Encoding UTF8
  Write-Warn "Initialized $EnvPath - fill in MONGODB_URI, UPLOAD_R2_*, and VIRUSTOTAL_API_KEY if needed."
}

Write-Info "Installing dependencies..."
if (Test-Path (Join-Path $InstallDir "package-lock.json")) {
  npm ci
} else {
  npm install
}

Write-Info "Building Next.js production bundle..."
npm run build

$PidFile = Join-Path $InstallDir ".modshaven.pid"
if (Test-Path $PidFile) {
  $OldPid = Get-Content $PidFile -ErrorAction SilentlyContinue
  if ($OldPid) {
    Stop-Process -Id ([int]$OldPid) -Force -ErrorAction SilentlyContinue
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

$HasPm2 = Get-Command "pm2" -ErrorAction SilentlyContinue
if ($HasPm2) {
  Write-Info "Starting Modshaven-tool via PM2 on port $Port..."
  pm2 delete modshaven-tool 2>$null | Out-Null
  $env:PORT = $Port
  pm2 start npm --name modshaven-tool -- run start -- -p $Port
  pm2 save | Out-Null
} else {
  Write-Info "Starting Modshaven-tool in background on port $Port..."
  $LogOut = Join-Path $InstallDir ".modshaven.log"
  $LogErr = Join-Path $InstallDir ".modshaven.err.log"
  $Proc = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", "set PORT=$Port&& npx --no-install next start -p $Port" -WorkingDirectory $InstallDir -WindowStyle Hidden -RedirectStandardOutput $LogOut -RedirectStandardError $LogErr -PassThru
  Set-Content -Path $PidFile -Value $Proc.Id
}

Write-Info "Waiting for server on http://localhost:$Port..."
$Ready = $false
for ($i = 0; $i -lt 30; $i++) {
  try {
    $null = Invoke-WebRequest -Uri "http://127.0.0.1:$Port" -UseBasicParsing -TimeoutSec 2
    $Ready = $true
    break
  } catch {
    Start-Sleep -Milliseconds 500
  }
}

if ($Ready) {
  Write-Info "Modshaven-tool is up and running at http://localhost:$Port"
  Write-Info "Config file: $EnvPath"
} else {
  Write-Warn "Server started in background but did not respond within 15s. Check logs in $InstallDir."
}

