# Installe cloudflared en service Windows (démarre avec le PC).
# Exécuter PowerShell EN ADMINISTRATEUR.
# Préférer: ..\startup\install-autostart.ps1 (tunnel + MT5 + API)
$ErrorActionPreference = "Stop"
& (Join-Path (Split-Path $PSScriptRoot) "startup\install-autostart.ps1")
