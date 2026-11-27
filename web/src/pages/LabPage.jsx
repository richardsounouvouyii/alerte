import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Beaker,
  ClipboardList,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import OrderTicket from '../components/trade/OrderTicket'
import Panel from '../components/ui/Panel'
import { LAB_EVENT, countUnjudged } from '../lib/suggestionsStore'
import { clampLot, isConfidentSetup, isSpreadWide } from '../lib/tradeMath'
import { useMarket } from '../context/MarketContext'
import { useToast } from '../context/ToastContext'

function draftFromSuggestion(suggestion, analysis) {
  const plan = analysis?.plan_trade || suggestion?.plan_trade
  const ticket = suggestion?.ticket
  if (!plan?.ordre_type && !ticket?.ordre_type) return null
  return {
    ordre_type: ticket?.ordre_type || plan.ordre_type,
    volume: clampLot(ticket?.volume ?? plan.lot ?? 0.01),
    price: Number(ticket?.price ?? plan.ordre_prix),
    sl: Number(ticket?.sl ?? plan.ordre_sl),
    tp: Number(ticket?.tp ?? plan.ordre_tp),
  }
}

export default function LabPage() {
  const {
    suggestion,
    suggestLoading,
    refreshSuggest,
    archiveCurrentSuggestion,
    analysis,
    positions,
    account,
  } = useMarket()
  const { showToast } = useToast()
  const [unjudged, setUnjudged] = useState(() => countUnjudged())

  useEffect(() => {
    const sync = () => setUnjudged(countUnjudged())
    sync()
    window.addEventListener(LAB_EVENT, sync)
    return () => window.removeEventListener(LAB_EVENT, sync)
  }, [])

  const active = Boolean(suggestion?.active)
  const plan = analysis?.plan_trade || suggestion?.plan_trade
  const action = analysis?.action || suggestion?.action || 'WAIT'
  const currency = account?.currency || plan?.currency || suggestion?.currency || 'USD'
  const draft = useMemo(
    () => draftFromSuggestion(suggestion, analysis),
    [suggestion, analysis],
  )
  const confident = isConfidentSetup(analysis) || active

  const bid = positions?.bid
  const ask = positions?.ask
  const spread =
    suggestion?.spread_pips != null
      ? Number(suggestion.spread_pips)
      : bid != null && ask != null
        ? Math.round((Number(ask) - Number(bid)) * 100000) / 10
        : null
  const spreadWide = isSpreadWide(spread)

  const skipToBilan = () => {
    archiveCurrentSuggestion()
    setUnjudged(countUnjudged())
    showToast('Envoyé au Bilan — on jugera plus tard si ça gagnait ou perdait', {
      tone: 'info',
    })
  }

  return (
    <section className="animate-rise space-y-3 pb-6">
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs tracking-wide text-base-content/45 uppercase">Labo</p>
            <p className="mt-1 text-2xl font-bold tracking-tight">Suggestion live</p>
            <p className="mt-1 text-sm text-base-content/55">
              Ce que le modèle propose maintenant — lot calé sur ton compte.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1"
            onClick={() => refreshSuggest({ toast: true })}
            disabled={suggestLoading}
          >
            {suggestLoading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Scan
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Chip label="Bid" value={bid != null ? Number(bid).toFixed(5) : '—'} />
          <Chip label="Ask" value={ask != null ? Number(ask).toFixed(5) : '—'} />
          <Chip
            label="Spread"
            value={spread != null ? `${spread} p` : '—'}
            warn={spreadWide}
          />
        </div>
      </div>

      {active && draft ? (
        <>
          <div className="rounded-2xl border border-success/40 bg-success/10 px-4 py-3">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-success">Setup confiant maintenant</p>
                <p className="mt-0.5 text-xs text-base-content/60">
                  {suggestion?.reason ||
                    'Valeurs déjà adaptées au solde. Prends-la sur Trade, ou envoie-la au Bilan.'}
                </p>
                {account?.balance != null ? (
                  <p className="mono mt-1 text-[11px] text-base-content/45">
                    Solde {Number(account.balance).toFixed(2)} {currency}
                    {plan?.risk_amount != null
                      ? ` · risque ≈ ${plan.risk_amount} ${currency}`
                      : ''}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <OrderTicket
            action={action}
            symbol={suggestion?.symbole || analysis?.symbole || 'EURUSDm'}
            score={suggestion?.score ?? analysis?.score}
            draft={draft}
            plan={plan}
            currency={currency}
            confident={confident}
          />

          {suggestion?.summary || analysis?.summary ? (
            <p className="rounded-xl bg-base-200/60 px-3 py-2 text-sm text-base-content/65">
              {suggestion?.summary || analysis?.summary}
            </p>
          ) : null}

          <div className="grid gap-2">
            <Link to="/trade" className="btn btn-primary gap-2">
              <Sparkles className="size-4" />
              Prendre sur Trade
              <ArrowRight className="size-4" />
            </Link>
            <button type="button" className="btn btn-ghost border border-base-300 gap-2" onClick={skipToBilan}>
              <ClipboardList className="size-4" />
              Pas maintenant → Bilan
            </button>
          </div>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-base-300 px-4 py-10 text-center">
          <Beaker className="mx-auto mb-2 size-8 text-base-content/30" />
          <p className="text-sm font-medium">Pas de suggestion fiable à l’instant</p>
          <p className="mt-1 text-xs text-base-content/50">
            {suggestion?.reason || 'Le scan tourne ~3 min. Reviens ou force un scan.'}
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm mt-4 gap-1"
            onClick={() => refreshSuggest({ toast: true })}
            disabled={suggestLoading}
          >
            {suggestLoading ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            Relancer le scan
          </button>
        </div>
      )}

      <Panel title="Séparation des pages" icon={<ClipboardList className="size-4 text-primary" />}>
        <ul className="space-y-2 text-sm text-base-content/65">
          <li>
            <strong className="text-base-content/80">Labo</strong> — suggestion live (maintenant)
          </li>
          <li>
            <strong className="text-base-content/80">Bilan</strong> — juger / évités / ratés (après)
          </li>
          <li>
            <strong className="text-base-content/80">Trade</strong> — éditer lot/SL/TP et simuler
          </li>
        </ul>
        <Link to="/bilan" className="btn btn-secondary btn-sm mt-3 w-full gap-2">
          Ouvrir le Bilan
          {unjudged > 0 ? <span className="badge badge-primary badge-sm">{unjudged}</span> : null}
          <ArrowRight className="size-4" />
        </Link>
      </Panel>
    </section>
  )
}

function Chip({ label, value, warn }) {
  return (
    <div
      className={`rounded-xl border px-2.5 py-2 ${
        warn ? 'border-warning/50 bg-warning/10' : 'border-base-300/70 bg-base-100/40'
      }`}
    >
      <p className="text-[10px] text-base-content/45">{label}</p>
      <p className={`mono text-xs font-medium ${warn ? 'text-warning' : ''}`}>{value}</p>
    </div>
  )
}
