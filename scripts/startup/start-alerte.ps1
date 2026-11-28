# Démarre MT5 + API Alerte au login Windows.
# Le tunnel Cloudflare est géré par le service Windows "cloudflared".
$ErrorActionPreference = "Continue"
$LogDir = Join-Path $env:LOCALAPPDATA "Alerte"
$LogFile = Join-Path $LogDir "startup.log"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-Log([string]$Msg) {
  $line = "{0:u}  {1}" -f (Get-Date), $Msg
  Add-Content -Path $LogFile -Value $line -Encoding utf8
}

Write-Log "=== start-alerte ==="

# Laisse le réseau / Wi‑Fi se stabiliser après boot
Start-Sleep -Seconds 20

# --- MetaTrader 5 ---
$Mt5 = "C:\Program Files\MetaTrader 5 EXNESS\terminal64.exe"
if (Test-Path $Mt5) {
  $running = Get-Process -Name "terminal64" -ErrorAction SilentlyContinue
  if (-not $running) {
    Write-Log "Lancement MT5..."
    Start-Process -FilePath $Mt5
  } else {
    Write-Log "MT5 déjà lancé (pid $($running.Id -join ','))"
  }
} else {
  Write-Log "MT5 introuvable: $Mt5"
}

# Petite pause pour que MT5 initialise
Start-Sleep -Seconds 15

# --- API FastAPI :8000 ---
$listening = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
if ($listening) {
  Write-Log "API déjà sur :8000"
} else {
  $Repo = "D:\workspaces\alerte"
  $Python = Join-Path $Repo ".venv\Scripts\python.exe"
  if (-not (Test-Path $Python)) {
    Write-Log "Python venv introuvable: $Python"
    exit 1
  }
  Write-Log "Lancement API uvicorn..."
  $args = @("-m", "uvicorn", "api.main:app", "--host", "127.0.0.1", "--port", "8000")
  Start-Process -FilePath $Python -ArgumentList $args -WorkingDirectory $Repo -WindowStyle Minimized
}

# --- Tunnel (service) ---
$svc = Get-Service -Name "cloudflared" -ErrorAction SilentlyContinue
if ($svc) {
  if ($svc.Status -ne "Running") {
    Write-Log "Démarrage service cloudflared..."
    try { Start-Service cloudflared } catch { Write-Log "Start-Service: $_" }
  } else {
    Write-Log "Service cloudflared déjà Running"
  }
} else {
  Write-Log "Service cloudflared absent — lance install-autostart.ps1 en admin"
}

Write-Log "=== fin start-alerte ==="
