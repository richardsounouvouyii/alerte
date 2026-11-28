# Installe :
# 1) service Windows cloudflared (tunnel fixe api.rishpour97.me)
# 2) tâche planifiée au login → MT5 + API
#
# Exécuter en PowerShell ADMINISTRATEUR :
#   cd D:\workspaces\alerte\scripts\startup
#   .\install-autostart.ps1

$ErrorActionPreference = "Stop"
$IsAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).
  IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $IsAdmin) {
  throw "Ouvre PowerShell en Administrateur, puis relance ce script."
}

$Repo = "D:\workspaces\alerte"
$TunnelDir = Join-Path $Repo "scripts\tunnel"
$ConfigPath = Join-Path $TunnelDir "config.yml"
$StartScript = Join-Path $Repo "scripts\startup\start-alerte.ps1"
$TaskName = "AlerteAutoStart"
$TunnelId = "d1776042-5d23-4d22-a541-7accc6c4d4d4"
$UserCred = Join-Path $env:USERPROFILE ".cloudflared\$TunnelId.json"

if (-not (Test-Path $ConfigPath)) {
  throw "config.yml manquant — lance d'abord scripts\tunnel\setup-named-tunnel.ps1"
}
if (-not (Test-Path $StartScript)) {
  throw "start-alerte.ps1 manquant"
}
if (-not (Test-Path $UserCred)) {
  throw "Credentials tunnel introuvables: $UserCred"
}

$Cloudflared = "C:\Program Files (x86)\cloudflared\cloudflared.exe"
if (-not (Test-Path $Cloudflared)) {
  $Cloudflared = "C:\Program Files\cloudflared\cloudflared.exe"
}
if (-not (Test-Path $Cloudflared)) {
  throw "cloudflared.exe introuvable"
}

# Le service Windows tourne sous SYSTEM → config dans systemprofile
$SysCfDir = "C:\Windows\System32\config\systemprofile\.cloudflared"
New-Item -ItemType Directory -Force -Path $SysCfDir | Out-Null
$SysCred = Join-Path $SysCfDir "$TunnelId.json"
$SysConfig = Join-Path $SysCfDir "config.yml"
Copy-Item -Force $UserCred $SysCred

@"
tunnel: $TunnelId
credentials-file: $SysCred

ingress:
  - hostname: api.rishpour97.me
    service: http://127.0.0.1:8000
  - service: http_status:404
"@ | Set-Content -Path $SysConfig -Encoding ascii

# Copie aussi pour usage manuel / user
$UserCfDir = Join-Path $env:USERPROFILE ".cloudflared"
Copy-Item -Force $SysConfig (Join-Path $UserCfDir "config.yml")
Copy-Item -Force $SysConfig $ConfigPath

Write-Host "Config service: $SysConfig" -ForegroundColor Cyan

# Arrêter tunnels manuels
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

$svc = Get-Service cloudflared -ErrorAction SilentlyContinue
if ($svc) {
  Write-Host "Service déjà présent — désinstallation puis réinstall..." -ForegroundColor Yellow
  Stop-Service cloudflared -Force -ErrorAction SilentlyContinue
  & $Cloudflared service uninstall 2>$null
  Start-Sleep -Seconds 2
}

# Nouvelle CLI : --config AVANT "service install" (pas après)
Write-Host "Installation service cloudflared..." -ForegroundColor Cyan
& $Cloudflared --config $SysConfig service install
if ($LASTEXITCODE -ne 0) {
  # Fallback sans flag (cherche config systemprofile)
  Write-Host "Retry: service install sans flag..." -ForegroundColor Yellow
  & $Cloudflared service install
  if ($LASTEXITCODE -ne 0) { throw "Échec cloudflared service install" }
}

# Force ImagePath correct (recommandé Cloudflare Windows)
$regPath = "HKLM:\SYSTEM\CurrentControlSet\Services\Cloudflared"
if (Test-Path $regPath) {
  $imagePath = "`"$Cloudflared`" --config=`"$SysConfig`" tunnel run"
  Set-ItemProperty -Path $regPath -Name ImagePath -Value $imagePath
  Write-Host "ImagePath registry OK" -ForegroundColor Green
}

Start-Service cloudflared
Start-Sleep -Seconds 3
Get-Service cloudflared | Format-List Name, Status, StartType

# Tâche au login
$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
}

$action = New-ScheduledTaskAction `
  -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$StartScript`""

$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2)

$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Principal $principal `
  -Description "Alerte: MT5 + API uvicorn au login (tunnel = service cloudflared)" | Out-Null

Write-Host ""
Write-Host "OK — au prochain démarrage + login Windows :" -ForegroundColor Green
Write-Host "  1) Service cloudflared → https://api.rishpour97.me"
Write-Host "  2) Tâche $TaskName → MT5 + API :8000"
Write-Host ""
Write-Host "Ta soeur : allumer le PC + se connecter a Windows."
Write-Host "Logs: $env:LOCALAPPDATA\Alerte\startup.log"
Write-Host ""
Write-Host "Test maintenant:" -ForegroundColor Yellow
Write-Host "  Invoke-RestMethod https://api.rishpour97.me/api/health"
