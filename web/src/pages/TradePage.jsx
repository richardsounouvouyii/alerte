import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  Beaker,
  Check,
  ClipboardList,
  FlaskConical,
  LoaderCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react'
import { countUnjudged } from '../lib/suggestionsStore'
import LiveOrderGate from '../components/trade/LiveOrderGate'
import LivePositionsWatch from '../components/trade/LivePositionsWatch'
import OrderEditor from '../components/trade/OrderEditor'
import OrderTicket from '../components/trade/OrderTicket'
import TradeSteps from '../components/trade/TradeSteps'
import Panel from '../components/ui/Panel'
import useSimHistory from '../hooks/useSimHistory'
import useSuggestCountdown from '../hooks/useSuggestCountdown'
import { formatLiveError, postJson } from '../lib/api'
import { ensureNotifyPermission } from '../lib/alertSound'
import { fingerprintSuggestion, markTaken, upsertMissed } from '../lib/suggestionsStore'
import {
  clampLot,
  isConfidentSetup,
  isLiveReady,
  isSpreadWide,
  liveScoreMin,
} from '../lib/tradeMath'
import { useAuth } from '../context/AuthContext'
import { useMarket } from '../context/MarketContext'
import { useToast } from '../context/ToastContext'

function draftFromPlan(plan, action) {
  if (!plan?.ordre_type) return null
  return {
    ordre_type: plan.ordre_type,
    volume: clampLot(plan.lot ?? 0.01),
    price: Number(plan.ordre_prix),
    sl: Number(plan.ordre_sl),
    tp: Number(plan.ordre_tp),
    action,
  }
}

export default function TradePage() {
  const {
    analysis,
    suggestion,
    suggestLoading,
    runAnalysis,
    refreshSuggest,
    archiveCurrentSuggestion,
    loading,
    refreshLight,
    positions,
    account,
  } = useMarket()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const { livePassword } = useAuth()
  const { items: simHistory, push: pushSim, clear: clearSims } = useSimHistory()

  const [draft, setDraft] = useState(null)
  const [phase, setPhase] = useState('preview') // preview | review | dry
  const [busy, setBusy] = useState(false)
  const [lastSim, setLastSim] = useState(null)
  const [lastSimName, setLastSimName] = useState('')
  const [spreadAck, setSpreadAck] = useState(false)
  const scanCd = useSuggestCountdown()

  const plan = analysis?.plan_trade || suggestion?.plan_trade
  const action = analysis?.action || suggestion?.action || 'WAIT'
  const currency = account?.currency || plan?.currency || suggestion?.currency || 'USD'
  const openList = positions?.positions || []
  const sourceMeta = analysis || suggestion
  const confident = isConfidentSetup(analysis) || Boolean(suggestion?.active)
  const liveReady =
    isLiveReady(analysis) ||
    isLiveReady(suggestion) ||
    Boolean(suggestion?.live_ready)
  const liveMin = liveScoreMin(sourceMeta)
  const canTrade = Boolean(draft?.ordre_type && (action === 'BUY' || action === 'SELL'))
  const waitReasons = (
    analysis?.wait_reasons ||
    suggestion?.wait_reasons ||
    []
  ).filter(Boolean)
  const symbol = analysis?.symbole || suggestion?.symbole || 'EURUSDm'
  const bilanPending = countUnjudged()

  useEffect(() => {
    ensureNotifyPermission()
  }, [])

  const bid = positions?.bid
  const ask = positions?.ask
  const spread =
    suggestion?.spread_pips != null
      ? Number(suggestion.spread_pips)
      : bid != null && ask != null
        ? Math.round((Number(ask) - Number(bid)) * 100000) / 10
        : null
  const spreadWide = isSpreadWide(spread)

  // Sync draft depuis analyse / suggestion auto
  useEffect(() => {
    const sourcePlan = analysis?.plan_trade || suggestion?.plan_trade
    const sourceAction = analysis?.action || suggestion?.action || 'WAIT'
    if (!sourcePlan?.ordre_type) {
      setDraft(null)
      setPhase('preview')
      setSpreadAck(false)
      return
    }
    setDraft((prev) => {
      const next = draftFromPlan(sourcePlan, sourceAction)
      if (!prev) return next
      if (prev.ordre_type === next.ordre_type) {
        return { ...next, volume: prev.volume, sl: prev.sl, tp: prev.tp, price: prev.price }
      }
      return next
    })
    setPhase('preview')
    setSpreadAck(false)
  }, [
    analysis?.timestamp_utc,
    suggestion?.timestamp_utc,
    analysis?.plan_trade?.ordre_type,
    suggestion?.plan_trade?.ordre_type,
    analysis?.action,
    suggestion?.action,
  ])

  // Confirmer (preview) → Simuler (review) → Live (après dry run)
  const stepId = phase === 'dry' ? 'live' : phase === 'review' ? 'dry' : 'preview'

  const confirmPayload = useMemo(() => {
    if (!draft) return null
    return {
      dry_run: true,
      confirm: false,
      volume: Number(draft.volume),
      sl: Number(draft.sl),
      tp: Number(draft.tp),
      price: Number(draft.price),
    }
  }, [draft])

  const goReview = () => {
    if (!canTrade) return
    setPhase('review')
  }

  const simulate = async () => {
    if (!confirmPayload) return
    if (spreadWide && !spreadAck) {
      showToast(`Spread large (${spread} p) — confirme l’alerte d’abord`, { tone: 'error' })
      return
    }
    setBusy(true)
    try {
      const data = await postJson('/api/trade/execute', confirmPayload)
      const at = new Date().toISOString()
      const name = `SIMU-${String(action || 'WAIT').toUpperCase()}-${at.slice(11, 16)}`
      setLastSim(data)
      setLastSimName(name)
      setPhase('dry')
      pushSim({
        ok: Boolean(data.ok),
        note: data.note,
        order: data.order,
        draft: { ...draft },
        action,
        score: analysis?.score ?? suggestion?.score,
        live: false,
        name,
        at,
      })
      const fp = fingerprintSuggestion(suggestion)
      if (fp) markTaken(fp)
      showToast(`${name} — ${data.note || 'Simulation OK'}`, {
        tone: data.ok ? 'success' : 'error',
        duration: 5500,
      })
      await refreshLight()
      window.setTimeout(() => {
        document
          .getElementById('sim-result')
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }, 80)
    } catch (e) {
      showToast(e.message || 'Simulation impossible', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const executeLive = async (passwordFromGate) => {
    if (!draft) return
    if (spreadWide && !spreadAck) {
      showToast(`Spread large (${spread} p) — confirme l’alerte d’abord`, { tone: 'error' })
      return
    }
    setBusy(true)
    const prevTickets = (openList || []).map((p) => p.ticket)
    try {
      const data = await postJson('/api/trade/execute', {
        dry_run: false,
        confirm: true,
        live_password: passwordFromGate || livePassword,
        volume: Number(draft.volume),
        sl: Number(draft.sl),
        tp: Number(draft.tp),
        price: Number(draft.price),
      })
      const at = new Date().toISOString()
      const name = `LIVE-${String(action || 'WAIT').toUpperCase()}-${at.slice(11, 16)}`
      setLastSim(data)
      setLastSimName(name)
      setPhase('dry')
      pushSim({
        ok: Boolean(data.ok),
        note: data.note,
        order: data.order,
        draft: { ...draft },
        action,
        score: analysis?.score ?? suggestion?.score,
        live: true,
        name,
        at,
        ticket: data.mt5_order || data.deal || null,
      })
      const fp = fingerprintSuggestion(suggestion)
      if (fp) markTaken(fp)
      showToast(
        `${name} — ${data.note || (data.ok ? 'Ordre réel envoyé' : 'Ordre réel refusé')}`,
        {
          tone: data.ok && data.sent ? 'success' : 'error',
          haptic: true,
          duration: 5500,
        },
      )
      await refreshLight()

      if (data.ok && data.sent) {
        const ticket = data.mt5_order || data.deal
        const q = new URLSearchParams({ fromLive: '1' })
        if (ticket) q.set('ticket', String(ticket))
        navigate(`/positions?${q.toString()}`, { state: { prevTickets } })
      }
    } catch (e) {
      const fmt = formatLiveError(e)
      showToast(fmt.message || 'Ordre réel impossible', { tone: fmt.tone })
    } finally {
      setBusy(false)
    }
  }

  const sendToLab = () => {
    if (suggestion?.active) {
      archiveCurrentSuggestion()
    } else if (draft && confident) {
      upsertMissed(
        {
          active: true,
          action,
          score: analysis?.score,
          symbole: symbol,
          summary: analysis?.summary,
          timestamp_utc: analysis?.timestamp_utc || new Date().toISOString(),
          balance: account?.balance,
          currency,
          ticket: {
            ordre_type: draft.ordre_type,
            volume: draft.volume,
            price: draft.price,
            sl: draft.sl,
            tp: draft.tp,
            risk_amount: plan?.risk_amount,
            currency,
          },
          plan_trade: plan,
        },
        { status: 'missed' },
      )
      showToast('Setup archivé dans le Bilan', { tone: 'info' })
    }
  }

  const score = analysis?.score ?? suggestion?.score
  const scanned = Boolean(analysis || suggestion)
  const waitingSetup = scanned && !canTrade

  return (
    <section className="animate-rise space-y-3 pb-6">
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs tracking-wide text-base-content/45 uppercase">Trade</p>
              <span className="badge badge-warning badge-sm gap-1 border-warning/40">
                <FlaskConical className="size-3" />
                Simulation par défaut
              </span>
            </div>
            <p className="mt-1 text-2xl font-bold tracking-tight">Prendre position</p>
            <p className="mt-1 text-sm text-base-content/55">
              Si ça te plaît : Confirmer → Simuler (papier) → puis Live seulement si tu veux du réel.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1"
            onClick={() => refreshSuggest({ toast: true })}
            disabled={suggestLoading || loading}
          >
            {suggestLoading || loading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            Chercher
          </button>
        </div>

        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-base-300/60 bg-base-100/40 px-3 py-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-base-content/55">
              <Timer className="size-3.5 shrink-0" />
              Prochain scan suggestion
            </div>
            <p className="mt-0.5 text-[10px] text-base-content/40">
              Toutes les ~3 min — ce n’est pas la durée du trade
            </p>
          </div>
          <span className="mono shrink-0 text-sm font-semibold tabular-nums">
            {scanCd.scanning ? 'scan…' : scanCd.label}
          </span>
        </div>

        <div className="mb-3 grid grid-cols-3 gap-2">
          <LiveChip label="Bid" value={bid != null ? Number(bid).toFixed(5) : '—'} />
          <LiveChip label="Ask" value={ask != null ? Number(ask).toFixed(5) : '—'} />
          <LiveChip
            label="Spread"
            value={spread != null ? `${spread} p` : '—'}
            warn={spreadWide}
          />
        </div>

        <TradeSteps active={stepId} />
      </div>

      <div className="rounded-2xl border border-warning/45 bg-warning/10 px-3 py-2.5">
        <p className="text-sm font-medium text-warning">
          Parcours : Confirmer → Simuler → Live
        </p>
        <p className="mt-0.5 text-[11px] text-base-content/55">
          1) Confirmer le setup · 2) Simuler = papier (aucun MT5) · 3) Live = mdp + slide vers
          Exness. « Plus tard (Bilan) » = archiver pour voir plus tard si tu aurais gagné/perdu.
        </p>
        {(analysis?.news?.note || suggestion?.news?.note) && (
          <p
            className={`mt-2 text-[11px] ${
              analysis?.news?.blocking || suggestion?.news?.blocking
                ? 'text-error'
                : 'text-base-content/55'
            }`}
          >
            News · {analysis?.news?.note || suggestion?.news?.note}
          </p>
        )}
      </div>

      {/* Statut clair : prêt / attendre / jamais scanné */}
      {canTrade && phase === 'preview' ? (
        <div className="rounded-2xl border border-success/40 bg-success/10 px-4 py-3">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-success">
                {liveReady
                  ? 'Setup prêt — Live autorisé'
                  : confident
                    ? 'Setup OK — simulation seulement'
                    : 'Setup BUY/SELL prêt'}
              </p>
              <p className="mt-0.5 text-xs text-base-content/60">
                ≥{liveMin} = le modèle est assez d’accord pour <em>autoriser</em> un Live — pas une
                garantie de gain. Tu simules toujours d’abord.
                {score != null ? ` Actuel |${score}|.` : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn btn-success btn-sm gap-1" onClick={goReview}>
                  <Check className="size-4" />
                  Confirmer
                  <span className="badge badge-warning badge-xs border-0">Simu</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    document.getElementById('trade-editor')?.scrollIntoView({ behavior: 'smooth' })
                  }}
                >
                  Revoir avant
                </button>
                <button type="button" className="btn btn-ghost btn-sm gap-1" onClick={sendToLab}>
                  <Beaker className="size-4" />
                  Plus tard (Bilan)
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {waitingSetup ? (
        <div className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-4">
          <p className="text-sm font-medium">
            Pas de trade maintenant —{' '}
            <span className="badge badge-warning badge-sm">
              {action === 'WAIT' ? 'WAIT' : action}
            </span>
            {score != null ? (
              <span className="mono ml-2 text-base-content/70">
                score {score > 0 ? `+${score}` : score}
              </span>
            ) : null}
          </p>
          <p className="mt-2 text-xs text-base-content/60">
            {suggestion?.reason ||
              analysis?.summary ||
              'Le modèle n’a pas de BUY/SELL assez clair. Tu n’es pas bloqué : relance un scan, ou attends le prochain auto.'}
          </p>
          {waitReasons.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {waitReasons.slice(0, 5).map((r) => (
                <li key={r} className="flex items-start gap-2 text-[11px] text-base-content/55">
                  <span className="badge badge-warning badge-xs mt-0.5 shrink-0">pourquoi</span>
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-primary btn-sm gap-1"
              onClick={() => refreshSuggest({ toast: true })}
              disabled={suggestLoading}
            >
              {suggestLoading ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <Sparkles className="size-4" />
              )}
              Chercher un setup
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm gap-1"
              onClick={runAnalysis}
              disabled={loading}
            >
              {loading ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              Forcer analyse
            </button>
            <Link to="/labo" className="btn btn-ghost btn-sm gap-1">
              <Beaker className="size-4" />
              Labo
            </Link>
          </div>
        </div>
      ) : null}

      {!scanned ? (
        <Panel>
          <p className="mb-3 text-sm text-base-content/60">
            Aucun scan encore. Lance une recherche — pas besoin du bouton Analyser.
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm gap-2"
            onClick={() => refreshSuggest({ toast: true })}
            disabled={suggestLoading}
          >
            {suggestLoading ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            Chercher un setup
          </button>
        </Panel>
      ) : null}

      {draft ? (
        <>
          <OrderTicket
            action={action}
            symbol={symbol}
            score={score}
            draft={draft}
            plan={plan}
            currency={currency}
            confident={confident}
          />

          {phase === 'preview' ? (
            <Panel title="Ajuster avant confirm">
              <div id="trade-editor">
                <OrderEditor
                  draft={draft}
                  onChange={setDraft}
                  plan={plan}
                  currency={currency}
                />
              </div>
              <button
                type="button"
                className="btn btn-primary mt-4 w-full gap-2"
                onClick={goReview}
                disabled={!canTrade}
              >
                Revoir & confirmer
                <span className="badge badge-warning badge-xs">Simulation</span>
                <ArrowRight className="size-4" />
              </button>
            </Panel>
          ) : null}
        </>
      ) : null}

      {draft && phase === 'review' ? (
        <Panel title="Confirmation">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="badge badge-warning gap-1">
              <FlaskConical className="size-3" />
              Simulation
            </span>
            <span className="badge badge-error badge-outline gap-1">Live = slide ci-dessous</span>
          </div>
          <p className="mb-3 text-sm text-base-content/60">
            Vérifie le ticket. Le bouton secondaire simule ; le slide envoie un ordre réel.
          </p>

          {spreadWide ? (
            <div className="mb-3 rounded-xl border border-warning/50 bg-warning/10 px-3 py-2.5">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                <div className="flex-1">
                  <p className="text-sm font-medium text-warning">Spread large ({spread} p)</p>
                  <p className="mt-0.5 text-xs text-base-content/60">
                    Au-dessus du seuil (2.0 p) — le coût d’entrée est élevé.
                  </p>
                  <label className="mt-2 flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-warning checkbox-xs"
                      checked={spreadAck}
                      onChange={(e) => setSpreadAck(e.target.checked)}
                    />
                    Je confirme malgré le spread
                  </label>
                </div>
              </div>
            </div>
          ) : null}

          <ul className="mb-4 space-y-1 mono text-xs text-base-content/70">
            <li>
              {draft.ordre_type} · {draft.volume} lot @ {Number(draft.price).toFixed(5)}
            </li>
            <li>
              SL {Number(draft.sl).toFixed(5)} · TP {Number(draft.tp).toFixed(5)}
            </li>
          </ul>
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-ghost btn-sm gap-1"
              onClick={() => setPhase('preview')}
              disabled={busy}
            >
              <ArrowLeft className="size-4" />
              Modifier
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm flex-1 gap-2"
              onClick={simulate}
              disabled={busy || (spreadWide && !spreadAck)}
            >
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
              Simuler (dry run)
            </button>
          </div>

          <div className="mt-4">
            {!liveReady ? (
              <div className="mb-2 rounded-xl border border-warning/35 bg-warning/10 px-3 py-2 text-[11px] text-base-content/65">
                Live bloqué : |score| &lt; {liveMin}. Tu peux quand même <strong>simuler</strong>.
              </div>
            ) : null}
            <LiveOrderGate
              busy={busy}
              disabled={(spreadWide && !spreadAck) || !liveReady}
              disabledReason={
                !liveReady
                  ? `Score trop bas pour Live (min ${liveMin})`
                  : 'Coche l’alerte spread d’abord'
              }
              onConfirmLive={executeLive}
            />
          </div>
        </Panel>
      ) : null}

      {phase === 'dry' && lastSim ? (
        <div id="sim-result">
          <Panel
            title={
              lastSim.dry_run === false
                ? `Résultat LIVE · ${lastSimName || '—'}`
                : `Résultat simulation · ${lastSimName || '—'}`
            }
          >
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {lastSim.dry_run === false ? (
                <span className="badge badge-error badge-sm">LIVE</span>
              ) : (
                <span className="badge badge-warning badge-sm">Simulation</span>
              )}
              <span className="mono badge badge-outline badge-sm">{lastSimName}</span>
            </div>
            <p className="mb-2 text-[11px] text-base-content/55">
              {lastSim.dry_run === false
                ? 'Celui-ci est réel → visible aussi dans MT5 / Positions.'
                : 'Paper seulement — PAS dans MT5. Ton nom est ci-dessus ; la liste complète est en bas de cette page.'}
            </p>
            <p
              className={`mono text-sm leading-relaxed ${
                lastSim.ok ? 'text-success' : 'text-error'
              }`}
            >
              {lastSim.note}
            </p>
            {/* Aperçu immédiat — pas besoin de scroller */}
            {simHistory.length > 0 ? (
              <div className="mt-3 rounded-xl border border-warning/35 bg-warning/10 px-3 py-2">
                <p className="mb-1.5 text-[10px] uppercase tracking-wide text-base-content/45">
                  Dernières simus (ici, pas MT5)
                </p>
                <div className="space-y-1">
                  {simHistory.slice(0, 3).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="mono font-medium">{s.name || 'SIMU'}</span>
                      <span className="text-base-content/45">{s.at?.slice(11, 19)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPhase('preview')}
              >
                Nouveau ticket
              </button>
              {lastSim.dry_run === false ? (
                <Link to="/positions" className="btn btn-primary btn-sm gap-2">
                  Voir les positions
                  <ArrowRight className="size-4" />
                </Link>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const el = document.getElementById('sim-history')
                    if (!el) return
                    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    el.classList.add('ring-2', 'ring-warning', 'rounded-2xl')
                    window.setTimeout(() => {
                      el.classList.remove('ring-2', 'ring-warning', 'rounded-2xl')
                    }, 2200)
                  }}
                >
                  Descendre à l’historique
                </button>
              )}
              <Link to="/bilan" className="btn btn-ghost btn-sm gap-1">
                <ClipboardList className="size-4" />
                Bilan
              </Link>
            </div>
          </Panel>
        </div>
      ) : null}

      <Panel title="Suivi live des positions">
        <p className="mb-3 text-xs text-base-content/50">
          Positions MT5 réelles uniquement (pas les simus). PnL + alerte si approche TP/SL.
        </p>
        <LivePositionsWatch positions={openList} currency={currency} />
      </Panel>

      {/* Historique EN BAS — là où tu regardes après le bouton */}
      <div id="sim-history" className="scroll-mt-24">
        <Panel title={`Mes simulations · ${simHistory.length}`}>
          <p className="mb-2 text-[11px] text-base-content/50">
            Noms du type <span className="mono">SIMU-SELL-17:29</span> — uniquement dans Alerte,
            jamais dans Exness / MT5.
          </p>
          {simHistory.length === 0 ? (
            <div className="rounded-xl border border-dashed border-base-300 px-3 py-4 text-center text-xs text-base-content/55">
              Aucune simu enregistrée. Sur un BUY/SELL : <strong>Confirmer → Simuler</strong>.
            </div>
          ) : (
            <div className="space-y-2">
              {simHistory.slice(0, 12).map((s) => (
                <div
                  key={s.id}
                  className="rounded-xl border border-warning/30 bg-warning/5 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="mono badge badge-warning badge-sm badge-outline">
                        {s.name || (s.live ? 'LIVE' : 'SIMU')}
                      </span>
                      {s.live ? (
                        <span className="badge badge-error badge-xs">LIVE</span>
                      ) : (
                        <span className="badge badge-warning badge-xs">Simu</span>
                      )}
                      <span
                        className={`badge badge-xs ${s.ok ? 'badge-success' : 'badge-error'}`}
                      >
                        {s.ok ? 'ok' : 'fail'}
                      </span>
                    </div>
                    <span className="mono text-[10px] text-base-content/40">
                      {s.at?.slice(11, 19)}
                    </span>
                  </div>
                  <p className="mono mt-1 text-[11px] text-base-content/65 leading-relaxed">
                    {s.draft?.ordre_type || s.action || '—'}
                    {s.draft?.volume != null ? ` · ${s.draft.volume} lot` : ''}
                    {s.draft?.price != null ? ` @ ${s.draft.price}` : ''}
                    {s.ticket ? ` · #${s.ticket}` : ''}
                  </p>
                  {s.note ? (
                    <p className="mt-0.5 text-[10px] text-base-content/45 leading-relaxed">
                      {s.note}
                    </p>
                  ) : null}
                </div>
              ))}
              <button type="button" className="btn btn-ghost btn-xs" onClick={clearSims}>
                Effacer l’historique simus
              </button>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Link to="/labo" className="btn btn-ghost btn-sm gap-1 border border-base-300">
          <Beaker className="size-4" />
          Labo
          {confident ? <span className="badge badge-success badge-xs">live</span> : null}
        </Link>
        <Link to="/bilan" className="btn btn-secondary btn-sm gap-1">
          <ClipboardList className="size-4" />
          Bilan
          {bilanPending > 0 ? (
            <span className="badge badge-primary badge-sm">{bilanPending}</span>
          ) : null}
        </Link>
      </div>
    </section>
  )
}

function LiveChip({ label, value, warn }) {
  return (
    <div
      className={`rounded-xl border px-2.5 py-2 ${
        warn
          ? 'border-warning/50 bg-warning/10'
          : 'border-base-300/70 bg-base-100/40'
      }`}
    >
      <p className="text-[10px] text-base-content/45">{label}</p>
      <p className={`mono text-xs font-medium ${warn ? 'text-warning' : ''}`}>{value}</p>
    </div>
  )
}
