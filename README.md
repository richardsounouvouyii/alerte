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
4. Variable d’environnement :
   - `VITE_API_URL` = URL **publique** de ton API  
     (ex. tunnel Cloudflare/ngrok vers ton PC `:8000`, ou plus tard ton VPS Windows)
5. Deploy.

Tant que `VITE_API_URL` pointe vers une API joignable + MT5 ouvert, le front Vercel fonctionne.

> Sans tunnel / URL publique, Vercel ne peut pas atteindre `localhost` de ton PC.

## Auth locale (rappel)

Mots de passe dans `data/secrets.json` (non versionné). Voir Compte / Login.
