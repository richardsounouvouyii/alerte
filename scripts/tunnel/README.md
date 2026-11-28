# Tunnel Cloudflare nommé (URL fixe)

## Important

- URL fixe ≠ API allumée si le **PC est éteint**.
- PC éteint → front Vercel OK, mais plus de données / trade.
- Pour 24/7 : VPS **Windows** + MT5 + ce même tunnel.

## Prérequis

1. Compte [Cloudflare](https://dash.cloudflare.com) (gratuit)
2. Un **domaine** ajouté dans Cloudflare (même gratuit / pas cher)
3. `cloudflared` installé (déjà fait sur ce PC)

## Setup une fois

Dans PowerShell (repo `alerte`) :

```powershell
cd D:\workspaces\alerte\scripts\tunnel
.\setup-named-tunnel.ps1 -Hostname "api.TONDOMAINE.com"
```

Le script :

1. Ouvre le login Cloudflare (navigateur)
2. Crée le tunnel `alerte-api`
3. Relie le DNS `api.TONDOMAINE.com` → tunnel
4. Écrit `config.yml`

Puis (PowerShell **Administrateur**) — tunnel + MT5 + API au démarrage :

```powershell
cd D:\workspaces\alerte\scripts\startup
.\install-autostart.ps1
```

Service `cloudflared` + tâche `AlerteAutoStart` (login Windows). `config.yml` reste local (non versionné).

## URL à coller

- Dans Vercel (optionnel) : `VITE_API_URL=https://api.TONDOMAINE.com`
- Ou dans l’app **Compte → URL API** (sans redéployer)

## Lancer à la main (sans service)

```powershell
.\run-tunnel.ps1
```
