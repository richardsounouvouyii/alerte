# Installe cloudflared en service Windows (démarre avec le PC).
# Exécuter PowerShell EN ADMINISTRATEUR.
$ErrorActionPreference = "Stop"
$Cloudflared = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
if (-not (Test-Path $Cloudflared)) {
  $Cloudflared = "C:\Program Files\cloudflared\cloudflared.exe"
}
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $Here "config.yml"
if (-not (Test-Path $ConfigPath)) {
  throw "config.yml manquant — lance setup-named-tunnel.ps1 d'abord"
}

Write-Host "Installation service cloudflared (admin requis)..." -ForegroundColor Cyan
& $Cloudflared service install --config $ConfigPath
if ($LASTEXITCODE -ne 0) {
  throw "Échec install service — ouvre PowerShell en Administrateur et réessaie"
}
Start-Service cloudflared -ErrorAction SilentlyContinue
Get-Service cloudflared -ErrorAction SilentlyContinue | Format-List *
Write-Host "OK — le tunnel devrait démarrer avec Windows (PC allumé)." -ForegroundColor Green
