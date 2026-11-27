param(
  [Parameter(Mandatory = $true)]
  [string]$Hostname,

  [string]$TunnelName = "alerte-api",
  [string]$OriginUrl = "http://127.0.0.1:8000"
)

$ErrorActionPreference = "Stop"
$Cloudflared = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
if (-not (Test-Path $Cloudflared)) {
  $Cloudflared = "C:\Program Files\cloudflared\cloudflared.exe"
}
if (-not (Test-Path $Cloudflared)) {
  throw "cloudflared.exe introuvable — installe Cloudflare.cloudflared via winget"
}

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $Here "config.yml"

Write-Host "1) Login Cloudflare (une fenêtre navigateur va s'ouvrir)..." -ForegroundColor Cyan
& $Cloudflared tunnel login
if ($LASTEXITCODE -ne 0) { throw "Login Cloudflare échoué" }

Write-Host "2) Création du tunnel '$TunnelName' (ignore si existe déjà)..." -ForegroundColor Cyan
& $Cloudflared tunnel create $TunnelName 2>$null
& $Cloudflared tunnel list

$CredDir = Join-Path $env:USERPROFILE ".cloudflared"
$Cred = Get-ChildItem $CredDir -Filter "*.json" |
  Where-Object { $_.Name -ne "cert.pem" } |
  Sort-Object LastWriteTime -Descending |
  Select-Object -First 1

if (-not $Cred) {
  throw "Fichier credentials tunnel introuvable dans $CredDir"
}

$TunnelId = [System.IO.Path]::GetFileNameWithoutExtension($Cred.Name)
Write-Host "Tunnel id: $TunnelId" -ForegroundColor Green

Write-Host "3) DNS $Hostname -> tunnel..." -ForegroundColor Cyan
& $Cloudflared tunnel route dns $TunnelName $Hostname

$yml = @"
tunnel: $TunnelId
credentials-file: $($Cred.FullName)

ingress:
  - hostname: $Hostname
    service: $OriginUrl
  - service: http_status:404
"@

Set-Content -Path $ConfigPath -Value $yml -Encoding utf8
Write-Host "Config écrite: $ConfigPath" -ForegroundColor Green
Write-Host ""
Write-Host "URL fixe API: https://$Hostname" -ForegroundColor Yellow
Write-Host "Colle-la dans Compte → URL API (ou VITE_API_URL sur Vercel)."
Write-Host "Ensuite: .\install-service.ps1   OU   .\run-tunnel.ps1"
