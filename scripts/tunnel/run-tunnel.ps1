$ErrorActionPreference = "Stop"
$Cloudflared = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
if (-not (Test-Path $Cloudflared)) {
  $Cloudflared = "C:\Program Files\cloudflared\cloudflared.exe"
}
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $Here "config.yml"
if (-not (Test-Path $ConfigPath)) {
  throw "config.yml manquant — lance d'abord setup-named-tunnel.ps1 -Hostname api.tondomaine.com"
}
Write-Host "Tunnel nommé avec $ConfigPath → http://127.0.0.1:8000" -ForegroundColor Cyan
& $Cloudflared tunnel --config $ConfigPath run
