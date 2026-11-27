import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, LogIn, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { getApiBase, getStoredApiUrl, setStoredApiUrl } from '../lib/api'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { login, isLoggedIn, session, passwordConfigured, authReady } = useAuth()
  const { showToast } = useToast()
  const [email, setEmail] = useState(session?.email || 'smoke@alerte.local')
  const [password, setPassword] = useState('')
  const [livePassword, setLivePassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showLivePassword, setShowLivePassword] = useState(false)
  const [apiUrl, setApiUrl] = useState(() => getStoredApiUrl() || getApiBase())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const from = location.state?.from?.pathname || '/signal'
  const onVercel =
    typeof window !== 'undefined' &&
    !/localhost|127\.0\.0\.1/.test(window.location.hostname)

  if (authReady && isLoggedIn) {
    return <Navigate to={from} replace />
  }

  const onSubmit = async (e) => {
    e.preventDefault()
    setError('')
    const cleanEmail = email.trim()
    if (!cleanEmail) {
      setError('Email requis')
      return
    }
    // Sur Vercel : enregistrer l’URL tunnel avant d’appeler l’API
    if (apiUrl.trim()) {
      const prev = getApiBase()
      const next = setStoredApiUrl(apiUrl)
      if (next !== prev) {
        window.location.reload()
        return
      }
    }
    setBusy(true)
    try {
      await login(cleanEmail, password, {
        livePassword: passwordConfigured ? undefined : livePassword,
      })
      showToast(
        passwordConfigured ? 'Session serveur connectée' : 'Compte créé — mdp ALERTE interdit',
        { tone: 'success', haptic: true },
      )
      navigate(from, { replace: true })
    } catch (err) {
      setError(err.message || 'Connexion impossible')
      showToast(err.message || 'Connexion impossible', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-4 py-8">
      <div className="mb-8">
        <p className="text-4xl font-extrabold tracking-tight text-primary">Alerte</p>
        <p className="mt-2 text-sm text-base-content/55">
          {!authReady
            ? 'Vérification serveur…'
            : passwordConfigured
              ? 'Connexion — email + mot de passe app'
              : 'Premier accès — email + mots de passe (pas ALERTE)'}
        </p>
      </div>

      <div className="mb-4 flex items-start gap-2 rounded-2xl border border-primary/25 bg-primary/5 px-3 py-2.5">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="text-xs text-base-content/65">
          Auth locale. Exemple : <span className="mono">smoke@alerte.local</span> / mdp app. L’œil
          affiche ce que tu tapes.
        </p>
      </div>

      <form className="space-y-3" onSubmit={onSubmit}>
        {onVercel || apiUrl ? (
          <label className="form-control w-full">
            <span className="mb-1 text-xs text-base-content/50">
              URL API (tunnel vers ton PC)
            </span>
            <input
              type="url"
              className="input input-bordered w-full bg-base-200 mono text-xs"
              placeholder="https://xxxx.trycloudflare.com"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              autoComplete="off"
              required={onVercel}
            />
            <span className="mt-1 text-[10px] text-base-content/45">
              PC allumé + API :8000 + tunnel Cloudflare. Pas besoin de redéployer Vercel.
            </span>
          </label>
        ) : null}

        <label className="form-control w-full">
          <span className="mb-1 text-xs text-base-content/50">Email</span>
          <input
            type="email"
            className="input input-bordered w-full bg-base-200"
            placeholder="smoke@alerte.local"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="username"
            required
          />
        </label>

        <label className="form-control w-full">
          <span className="mb-1 text-xs text-base-content/50">
            {passwordConfigured ? 'Mot de passe app' : 'Créer un mot de passe app (≠ ALERTE)'}
          </span>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              className="input input-bordered w-full bg-base-200 pr-12"
              placeholder="Tape ton mot de passe"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={passwordConfigured ? 'current-password' : 'new-password'}
              required
              minLength={4}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square absolute top-1/2 right-1 -translate-y-1/2"
              aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </label>

        {!passwordConfigured ? (
          <label className="form-control w-full">
            <span className="mb-1 text-xs text-base-content/50">
              Mot de passe Live (ordres réels, ≠ ALERTE)
            </span>
            <div className="relative">
              <input
                type={showLivePassword ? 'text' : 'password'}
                className="input input-bordered w-full bg-base-200 pr-12"
                placeholder="Tape le mdp Live"
                value={livePassword}
                onChange={(e) => setLivePassword(e.target.value)}
                autoComplete="off"
                required
                minLength={4}
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square absolute top-1/2 right-1 -translate-y-1/2"
                aria-label={
                  showLivePassword ? 'Masquer le mot de passe Live' : 'Afficher le mot de passe Live'
                }
                onClick={() => setShowLivePassword((v) => !v)}
              >
                {showLivePassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </label>
        ) : null}

        {error ? <p className="text-xs text-error">{error}</p> : null}

        <button type="submit" className="btn btn-primary mt-2 w-full gap-2" disabled={busy || !authReady}>
          <LogIn className="size-4" />
          {busy ? 'Connexion…' : passwordConfigured ? 'Se connecter' : 'Créer & entrer'}
        </button>
      </form>
    </div>
  )
}
