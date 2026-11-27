# alerte

Dashboard Forex EUR/USD — API FastAPI + web Vite (lecture / trade MT5).

## Structure

| Dossier | Rôle |
|---------|------|
| `web/` | Front React (Vite) — déployable sur Vercel |
| `api/` + `market_intel/` | API FastAPI — **Windows + MT5** (PC ou VPS) |

## Local

```bash
# API (racine du repo)
.\.venv\Scripts\python.exe -m uvicorn api.main:app --reload --host 127.0.0.1 --port 8000

# Front
cd web && npm run dev
```

Front local : http://localhost:5180/ (proxy `/api` → `:8000`).

## Déployer le front sur Vercel

1. Importe le repo GitHub `alerte` dans Vercel.
2. **Root Directory** = `web`
3. Build : `npm run build` · Output : `dist`
4. (Optionnel) `VITE_API_URL` = URL publique de l’API  
5. Deploy.

Tu peux aussi coller l’URL API dans **Compte → URL API** (sans redéployer).

### Tunnel Cloudflare (URL fixe)

Voir `scripts/tunnel/README.md`.

- Tunnel **quick** : URL change à chaque lancement  
- Tunnel **nommé** : URL fixe (`api.tondomaine.com`) + service Windows  
- PC **éteint** → API offline (il faut un VPS Windows pour le 24/7)

## Auth locale (rappel)

Mots de passe dans `data/secrets.json` (non versionné). Voir Compte / Login.
