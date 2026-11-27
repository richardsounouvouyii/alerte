import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { KeyRound, LogIn, LogOut, Server, Shield, ShieldCheck, UserRound } from 'lucide-react'
import Panel from '../components/ui/Panel'
import Row from '../components/ui/Row'
import { useAuth } from '../context/AuthContext'
import { useMarket } from '../context/MarketContext'
import { useToast } from '../context/ToastContext'
import { getApiBase, getJson, getStoredApiUrl, postJson, setStoredApiUrl } from '../lib/api'
import { loadManageSettings, saveManageSettings } from '../lib/manageSettings'
import { loadSemiAuto, loadSemiAutoSkips, saveSemiAuto } from '../lib/semiAuto'

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return 'AL'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export default function AccountPage() {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const {
    session,
    isLoggedIn,
    logout,
    changeAppPassword,
    livePassword,
    setLivePassword,
    liveIsDefault,
    liveMustConfirm,
    livePin,
    setLivePin,
    syncLiveFromServer,
  } = useAuth()
  const { account, online, openCount, floatPnl, wsConnected } = useMarket()

  const [appCurrent, setAppCurrent] = useState('')
  const [appNext, setAppNext] = useState('')
  const [liveNext, setLiveNext] = useState('')
  const [pinNext, setPinNext] = useState('')
  const [manage, setManage] = useState(() => loadManageSettings())
  const [semi, setSemi] = useState(() => loadSemiAuto())
  const [semiSkips, setSemiSkips] = useState(() => loadSemiAutoSkips())
  const [reliability, setReliability] = useState(null)
  const [auditFilter, setAuditFilter] = useState({ action: '', mode: 'all', ok: 'all' })
  const [apiUrlDraft, setApiUrlDraft] = useState(() => getStoredApiUrl() || getApiBase())

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await getJson('/api/model/reliability')
        if (!cancelled) setReliability(data)
      } catch {
        if (!cancelled) setReliability({ ready: false, summary: 'Fiabilité illisible' })
      }
    })()
    const sync = () => setSemi(loadSemiAuto())
    const syncSkips = () => setSemiSkips(loadSemiAutoSkips())
    window.addEventListener('alerte:semi-auto', sync)
    window.addEventListener('alerte:semi-auto-skips', syncSkips)
    return () => {
      cancelled = true
      window.removeEventListener('alerte:semi-auto', sync)
      window.removeEventListener('alerte:semi-auto-skips', syncSkips)
    }
  }, [])

  const semiStatus =
    semi.killSwitch === true
      ? 'en pause — kill-switch ON'
      : reliability?.ready
        ? 'actif — prend les LIMIT seul'
        : 'attend la fiabilité (cases vertes)'

  useEffect(() => {
    const sync = () => setManage(loadManageSettings())
    window.addEventListener('alerte:manage-settings', sync)
    return () => window.removeEventListener('alerte:manage-settings', sync)
  }, [])

  const displayName = session?.name || (account?.login ? `MT5 ${account.login}` : 'Invité')
  const displayEmail = session?.email || account?.server || 'session locale'

  const patchManage = (partial) => {
    const next = saveManageSettings({ ...manage, ...partial })
    setManage(next)
  }

  const patchSemi = (partial) => {
    const next = saveSemiAuto({ ...semi, ...partial })
    setSemi(next)
  }

  const onLogout = () => {
    logout()
    showToast('Déconnecté', { tone: 'info' })
    navigate('/login')
  }

  const [auditRows, setAuditRows] = useState([])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!isLoggedIn) {
        setAuditRows([])
        return
      }
      try {
        const q = new URLSearchParams({ limit: '40' })
        if (auditFilter.action) q.set('action', auditFilter.action)
        if (auditFilter.mode === 'live') q.set('dry_run', 'false')
        if (auditFilter.mode === 'simu') q.set('dry_run', 'true')
        if (auditFilter.ok === 'ok') q.set('ok', 'true')
        if (auditFilter.ok === 'fail') q.set('ok', 'false')
        const data = await getJson(`/api/audit?${q}`)
        if (!cancelled) setAuditRows(data.rows || [])
      } catch {
        if (!cancelled) setAuditRows([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isLoggedIn, auditFilter])

  useEffect(() => {
    if (isLoggedIn) syncLiveFromServer()
  }, [isLoggedIn, syncLiveFromServer])

  const onChangeAppPass = async (e) => {
    e.preventDefault()
    try {
      await changeAppPassword(appCurrent, appNext)
      setAppCurrent('')
      setAppNext('')
      showToast('Mot de passe app serveur mis à jour', { tone: 'success' })
    } catch (err) {
      showToast(err.message || 'Impossible', { tone: 'error' })
    }
  }

  const onSaveLivePass = async (e) => {
    e.preventDefault()
    try {
      await setLivePassword(liveNext)
      setLiveNext('')
      showToast('Mot de passe Live serveur enregistré', { tone: 'success', haptic: true })
    } catch (err) {
      showToast(err.message || 'Impossible', { tone: 'error' })
    }
  }

  const onVerifyLive = async () => {
    try {
      await postJson('/api/auth/verify-live', {
        live_password: liveNext || livePassword,
      })
      showToast('Mdp Live OK (serveur)', { tone: 'success' })
      await syncLiveFromServer()
    } catch (err) {
      showToast(err.message || 'Mdp Live refusé', { tone: 'error' })
    }
  }

  const onSavePin = (e) => {
    e.preventDefault()
    try {
      setLivePin(pinNext)
      setPinNext('')
      showToast(pinNext ? 'PIN appareil enregistré' : 'PIN appareil désactivé', {
        tone: 'success',
      })
    } catch (err) {
      showToast(err.message || 'PIN invalide', { tone: 'error' })
    }
  }

  return (
    <section className="animate-rise space-y-3 pb-6">
      <div className="rounded-3xl border border-base-300/80 bg-base-200/80 p-4">
        <div className="flex items-center gap-3">
          <div className="flex size-14 items-center justify-center rounded-full bg-primary/15 text-lg font-bold tracking-wide text-primary ring-2 ring-primary/25">
            {initials(displayName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-semibold">{displayName}</p>
            <p className="truncate text-xs text-base-content/45">{displayEmail}</p>
            <p className="mt-1 text-[11px] text-base-content/40">
              {isLoggedIn ? 'Connecté (app)' : 'Non connecté'}
              {online ? ' · MT5 OK' : ' · MT5 off'}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          {isLoggedIn ? (
            <button type="button" className="btn btn-outline btn-error btn-sm gap-2" onClick={onLogout}>
              <LogOut className="size-4" />
              Déconnexion
            </button>
          ) : (
            <Link to="/login" className="btn btn-primary btn-sm gap-2">
              <LogIn className="size-4" />
              Connexion
            </Link>
          )}
          <Link to="/positions" className="btn btn-ghost btn-sm">
            Positions
          </Link>
        </div>
      </div>

      <Panel title="Compte trading MT5" icon={<UserRound className="size-4 text-primary" />}>
        <div className="space-y-2 text-sm">
          <Row label="Login" value={account?.login} />
          <Row label="Serveur" value={account?.server} />
          <Row label="Solde" value={account ? `${account.balance.toFixed(2)} ${account.currency}` : '—'} />
          <Row label="Equity" value={account ? account.equity.toFixed(2) : '—'} />
          <Row label="Marge libre" value={account ? account.margin_free?.toFixed?.(2) : '—'} />
          <Row label="Trade autorisé" value={account?.trade_allowed ? 'oui' : 'non'} />
          <Row label="Positions" value={openCount} />
          <Row
            label="PnL flottant"
            value={floatPnl.toFixed(2)}
            valueClass={floatPnl >= 0 ? 'text-success' : 'text-error'}
          />
        </div>
      </Panel>

      <Panel title="Semi-auto" icon={<Shield className="size-4 text-warning" />}>
        <p className="mb-2 text-xs text-base-content/55">
          Dès que toutes les cases sont vertes, le semi-auto <strong>se déclenche tout seul</strong>{' '}
          (LIMIT score ≥ 14), même si tu n’es pas là. Aucun bouton à appuyer. Le kill-switch sert
          seulement à <strong>mettre en pause</strong> si tu le veux.
        </p>
        <p className="mb-3 text-[11px] text-base-content/50">
          État : <span className="font-medium text-base-content/70">{semiStatus}</span>
          {reliability?.summary ? ` — ${reliability.summary}` : ''}
        </p>
        {(reliability?.checks || []).map((c) => (
          <div
            key={c.id}
            className="mb-1.5 flex items-center justify-between gap-2 rounded-lg border border-base-300/50 px-2.5 py-1.5 text-[11px]"
          >
            <span>{c.label}</span>
            <span className={c.ok ? 'text-success' : 'text-warning'}>
              {c.value ?? '—'}
              {c.need != null ? ` / ${c.need}` : ''} {c.ok ? '✓' : '✗'}
            </span>
          </div>
        ))}
        {reliability?.journal?.pending != null ? (
          <p className="mb-2 text-[11px] text-base-content/50">
            Journal PENDING :{' '}
            <span className="font-medium text-base-content/70">{reliability.journal.pending}</span>
            {' — '}
            <Link to="/journal" className="link link-hover link-primary">
              ouvrir Journal
            </Link>
          </p>
        ) : null}
        <div className="mt-2 space-y-2 text-sm">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2">
            <span>Pause (kill-switch) — optionnel</span>
            <input
              type="checkbox"
              className="toggle toggle-warning toggle-sm"
              checked={semi.killSwitch === true}
              onChange={(e) => {
                patchSemi({ killSwitch: e.target.checked })
                showToast(
                  e.target.checked
                    ? 'Pause ON — semi-auto coupé'
                    : reliability?.ready
                      ? 'Pause OFF — semi-auto reprend seul'
                      : 'Pause OFF — démarrera dès que les cases sont vertes',
                  { tone: e.target.checked ? 'warning' : 'success', haptic: true },
                )
              }}
            />
          </label>
        </div>
        {semiSkips.length > 0 ? (
          <div className="mt-3">
            <p className="mb-1.5 text-[10px] uppercase tracking-wide text-base-content/40">
              Derniers skips semi-auto
            </p>
            <div className="max-h-36 space-y-1 overflow-y-auto">
              {semiSkips.slice(0, 8).map((s, i) => (
                <div
                  key={`${s.ts}-${i}`}
                  className="rounded-lg border border-base-300/50 px-2.5 py-1.5 text-[10px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="badge badge-xs badge-outline">{s.reason}</span>
                    <span className="mono text-base-content/40">
                      {String(s.ts || '').slice(11, 19)}
                    </span>
                  </div>
                  {s.note ? (
                    <p className="mt-0.5 text-base-content/55 leading-relaxed">{s.note}</p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Panel>

      <Panel title="Gestion auto des positions" icon={<Shield className="size-4 text-primary" />}>
        <p className="mb-3 text-xs text-base-content/55">
          Trailing / BE / adverse / TP+ sur Positions. Auto Live applique vraiment sur MT5 —
          laisse OFF tant que tu testes.
        </p>
        <div className="space-y-2 text-sm">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2">
            <span>Scan auto (simulation)</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={manage.autoScan}
              onChange={(e) => patchManage({ autoScan: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-error/35 bg-error/5 px-3 py-2">
            <span>Auto Live (appliquer SL/TP)</span>
            <input
              type="checkbox"
              className="toggle toggle-error toggle-sm"
              checked={manage.autoLive}
              onChange={(e) => {
                patchManage({ autoLive: e.target.checked })
                showToast(
                  e.target.checked
                    ? 'Auto Live ON — les ajustements partent sur MT5'
                    : 'Auto Live OFF — simulation seulement',
                  { tone: e.target.checked ? 'error' : 'info', haptic: true },
                )
              }}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2">
            <span>Adverse (perdre moins)</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={manage.applyAdverse}
              onChange={(e) => patchManage({ applyAdverse: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2">
            <span>TP+ (gagner plus)</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={manage.applyTpExtend}
              onChange={(e) => patchManage({ applyTpExtend: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2">
            <span>Partial 50% TP</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={manage.applyPartial !== false}
              onChange={(e) => patchManage({ applyPartial: e.target.checked })}
            />
          </label>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2">
            <span>Suivre retournement signal</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={manage.useSignal}
              onChange={(e) => patchManage({ useSignal: e.target.checked })}
            />
          </label>
        </div>
      </Panel>

      <Panel title="Mot de passe Live (ordres réels)" icon={<KeyRound className="size-4 text-error" />}>
        <p className="mb-3 text-xs text-base-content/55">
          Source de vérité = serveur. Cache local :{' '}
          <span className="mono">
            {livePassword ? '•'.repeat(Math.min(8, livePassword.length)) : 'vide'}
          </span>
          {liveIsDefault ? (
            <span className="badge badge-warning badge-xs ml-2">serveur = défaut</span>
          ) : (
            <span className="badge badge-success badge-xs ml-2">serveur custom</span>
          )}
          {liveMustConfirm ? (
            <span className="badge badge-error badge-xs ml-2">re-saisir</span>
          ) : null}
        </p>
        {(liveIsDefault || liveMustConfirm) && (
          <p className="mb-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-warning-content/80">
            Change le mdp Live (≠ ALERTE) — le cache local ne prime jamais sur l’API.
          </p>
        )}
        <form className="space-y-2" onSubmit={onSaveLivePass}>
          <input
            type="password"
            className="input input-bordered input-sm w-full"
            placeholder="Nouveau mdp Live (≠ ALERTE, min. 4)"
            value={liveNext}
            onChange={(e) => setLiveNext(e.target.value)}
            minLength={4}
            required
            autoComplete="off"
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-error btn-sm">
              Enregistrer serveur
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onVerifyLive}>
              Vérifier
            </button>
          </div>
        </form>
        <form className="mt-3 space-y-2 border-t border-base-300/50 pt-3" onSubmit={onSavePin}>
          <p className="text-[11px] text-base-content/50">
            PIN appareil (optionnel, 4–6 chiffres) — demandé en plus sur le slide Live.
            {livePin ? ' · actif' : ' · off'}
          </p>
          <input
            type="password"
            inputMode="numeric"
            className="input input-bordered input-sm w-full"
            placeholder={livePin ? 'Nouveau PIN ou vide pour off' : 'Définir un PIN'}
            value={pinNext}
            onChange={(e) => setPinNext(e.target.value.replace(/\D/g, '').slice(0, 6))}
            autoComplete="off"
          />
          <button type="submit" className="btn btn-outline btn-sm">
            {pinNext ? 'Enregistrer PIN' : 'Désactiver PIN'}
          </button>
        </form>
      </Panel>

      <Panel title="Mot de passe app" icon={<ShieldCheck className="size-4 text-primary" />}>
        <p className="mb-3 text-xs text-base-content/55">
          Protège l’accès à l’app sur cet appareil (session locale).
        </p>
        <form className="space-y-2" onSubmit={onChangeAppPass}>
          <input
            type="password"
            className="input input-bordered input-sm w-full"
            placeholder="Mot de passe actuel"
            value={appCurrent}
            onChange={(e) => setAppCurrent(e.target.value)}
            autoComplete="current-password"
          />
          <input
            type="password"
            className="input input-bordered input-sm w-full"
            placeholder="Nouveau (min. 4)"
            value={appNext}
            onChange={(e) => setAppNext(e.target.value)}
            minLength={4}
            required
            autoComplete="new-password"
          />
          <button type="submit" className="btn btn-primary btn-sm">
            Changer le mdp app
          </button>
        </form>
      </Panel>

      <Panel title="Terminal" icon={<Server className="size-4 text-primary" />}>
        <div className="space-y-2 text-sm">
          <Row label="Terminal" value={account?.terminal || '—'} />
          <Row label="Statut API" value={online ? 'connecté' : 'déconnecté'} />
          <Row label="Push WS" value={wsConnected ? 'actif' : 'polling'} />
        </div>
      </Panel>

      <Panel title="URL API (Vercel → ton PC)" icon={<Server className="size-4 text-warning" />}>
        <p className="mb-2 text-xs text-base-content/55">
          Colle ici l’URL du tunnel Cloudflare (fixe ou temporaire). Enregistré sur cet appareil —
          <strong> pas besoin de redéployer Vercel</strong> à chaque changement.
        </p>
        <p className="mb-2 mono text-[10px] text-base-content/40">
          Actuelle : {getApiBase() || '(local / proxy Vite)'}
        </p>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            const saved = setStoredApiUrl(apiUrlDraft)
            showToast(
              saved
                ? `API URL enregistrée — recharge la page`
                : 'URL effacée — retour proxy / VITE_API_URL',
              { tone: 'success' },
            )
            window.setTimeout(() => window.location.reload(), 600)
          }}
        >
          <input
            type="url"
            className="input input-bordered input-sm w-full mono text-xs"
            placeholder="https://xxx.trycloudflare.com ou https://api.tondomaine.com"
            value={apiUrlDraft}
            onChange={(e) => setApiUrlDraft(e.target.value)}
            autoComplete="off"
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary btn-sm">
              Enregistrer URL API
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setApiUrlDraft('')
                setStoredApiUrl('')
                showToast('URL effacée — recharge…', { tone: 'info' })
                window.setTimeout(() => window.location.reload(), 600)
              }}
            >
              Effacer
            </button>
          </div>
        </form>
      </Panel>

      <Panel title="Audit Live (serveur)" icon={<ShieldCheck className="size-4 text-primary" />}>
        <div className="mb-2 flex flex-wrap gap-1.5">
          <select
            className="select select-bordered select-xs"
            value={auditFilter.action}
            onChange={(e) => setAuditFilter((f) => ({ ...f, action: e.target.value }))}
          >
            <option value="">Toutes actions</option>
            <option value="execute">execute</option>
            <option value="close">close</option>
            <option value="close_partial">close_partial</option>
            <option value="modify">modify</option>
            <option value="manage">manage</option>
            <option value="semi_auto">semi_auto</option>
            <option value="semi_auto_skip">semi_auto_skip</option>
          </select>
          <select
            className="select select-bordered select-xs"
            value={auditFilter.mode}
            onChange={(e) => setAuditFilter((f) => ({ ...f, mode: e.target.value }))}
          >
            <option value="all">simu + live</option>
            <option value="live">LIVE</option>
            <option value="simu">simu</option>
          </select>
          <select
            className="select select-bordered select-xs"
            value={auditFilter.ok}
            onChange={(e) => setAuditFilter((f) => ({ ...f, ok: e.target.value }))}
          >
            <option value="all">ok / fail</option>
            <option value="ok">ok</option>
            <option value="fail">fail</option>
          </select>
        </div>
        {auditRows.length === 0 ? (
          <p className="text-xs text-base-content/50">Aucune action enregistrée pour l’instant.</p>
        ) : (
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {auditRows.map((r) => (
              <div
                key={r.id}
                className="rounded-lg border border-base-300/50 bg-base-100/30 px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="badge badge-xs badge-outline">{r.action}</span>
                  <span className="mono text-[10px] text-base-content/40">
                    {String(r.timestamp_utc || '').slice(11, 19)}
                  </span>
                </div>
                <p className="mono mt-0.5 text-[10px] text-base-content/60 leading-relaxed">
                  {r.dry_run ? 'simu' : 'LIVE'}
                  {r.ok == null ? '' : r.ok ? ' · ok' : ' · fail'}
                  {r.reason ? ` · ${r.reason}` : ''}
                  {r.ticket ? (
                    <>
                      {' · '}
                      <Link
                        to={`/positions?ticket=${r.ticket}`}
                        className="link link-primary no-underline"
                      >
                        #{r.ticket}
                      </Link>
                    </>
                  ) : null}
                  {r.volume != null ? ` · ${r.volume} lot` : ''}
                  {r.note ? ` · ${r.note}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </section>
  )
}
