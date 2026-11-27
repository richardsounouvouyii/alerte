import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Beaker,
  BookOpen,
  ChevronRight,
  Inbox,
  LoaderCircle,
  RefreshCw,
  Target,
  TrendingDown,
  TrendingUp,
  Clock3,
} from 'lucide-react'
import JournalDetailSheet from '../components/journal/JournalDetailSheet'
import WinrateWeekChart from '../components/journal/WinrateWeekChart'
import MiniStat from '../components/ui/MiniStat'
import PageSkeleton from '../components/ui/PageSkeleton'
import Panel from '../components/ui/Panel'
import { getJson, postJson } from '../lib/api'
import { badgeClass } from '../lib/signal'
import { useMarket } from '../context/MarketContext'
import { useToast } from '../context/ToastContext'

const FILTERS = [
  { id: 'ALL', label: 'Tous' },
  { id: 'BUY', label: 'BUY' },
  { id: 'SELL', label: 'SELL' },
  { id: 'WAIT', label: 'Attendre' },
]

const OUTCOME_FILTERS = [
  { id: 'ALL', label: 'Tous résultats' },
  { id: 'PENDING', label: 'En cours' },
  { id: 'TP_HIT', label: 'TP' },
  { id: 'SL_HIT', label: 'SL' },
  { id: 'EXPIRED', label: 'Expirés' },
]

function signalLabel(signal) {
  if (signal === 'WAIT') return 'Attendre'
  return signal || '—'
}

function outcomeMeta(outcome) {
  switch (outcome) {
    case 'TP_HIT':
      return {
        label: 'TP touché',
        short: 'Gagné',
        tone: 'border-success/40 bg-success/10',
        badge: 'badge-success',
      }
    case 'SL_HIT':
      return {
        label: 'SL touché',
        short: 'Perdu',
        tone: 'border-error/40 bg-error/10',
        badge: 'badge-error',
      }
    case 'EXPIRED':
      return {
        label: 'Expiré',
        short: 'Expiré',
        tone: 'border-base-300/70 bg-base-100/40',
        badge: 'badge-ghost',
      }
    case 'PENDING':
    default:
      return {
        label: 'En attente',
        short: 'Pending',
        tone: 'border-warning/35 bg-warning/10',
        badge: 'badge-warning',
      }
  }
}

function formatWhen(ts) {
  if (!ts) return '—'
  return String(ts).replace('T', ' ').slice(0, 16)
}

function isConfidentRow(row) {
  const score = Math.abs(Number(row.score) || 0)
  return (row.signal === 'BUY' || row.signal === 'SELL') && score >= 11
}

export default function JournalPage() {
  const { journal, refreshLight, runAnalysis, loading } = useMarket()
  const { showToast } = useToast()
  const [filter, setFilter] = useState('ALL')
  const [outcomeFilter, setOutcomeFilter] = useState('ALL')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState(null)
  const [reliability, setReliability] = useState(null)

  const list = journal?.recent || []
  const wins = journal?.wins ?? journal?.outcomes?.TP_HIT ?? 0
  const losses = journal?.losses ?? journal?.outcomes?.SL_HIT ?? 0
  const pending = journal?.pending_trades ?? journal?.outcomes?.PENDING ?? 0
  const decided = journal?.decided_trades ?? 0
  const winrate = journal?.winrate_pct
  const weekSeries = journal?.winrate_7d || []

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await getJson('/api/model/reliability')
        if (!cancelled) setReliability(data)
      } catch {
        if (!cancelled) setReliability(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [decided, wins, pending])

  const rows = useMemo(() => {
    return list.filter((r) => {
      if (filter !== 'ALL' && r.signal !== filter) return false
      if (outcomeFilter !== 'ALL' && (r.outcome || 'PENDING') !== outcomeFilter) return false
      return true
    })
  }, [list, filter, outcomeFilter])

  const selectedLive = useMemo(() => {
    if (!selected) return null
    return list.find((r) => r.id === selected.id) || selected
  }, [list, selected])

  const headline =
    decided === 0
      ? 'Pas encore de BUY/SELL tranchés'
      : wins >= losses
        ? 'Les TP sortent plus souvent que les SL'
        : 'Plus de SL que de TP — à surveiller'

  const evaluate = async () => {
    setBusy(true)
    try {
      const data = await postJson('/api/journal/evaluate', {})
      await refreshLight()
      const n = data?.count ?? 0
      showToast(
        n > 0 ? `${n} signal${n > 1 ? 's' : ''} réévalué${n > 1 ? 's' : ''}` : 'Rien de nouveau à trancher',
        { tone: n > 0 ? 'success' : 'info' },
      )
    } catch (e) {
      showToast(e.message || 'Réévaluation impossible', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  if (journal == null) {
    return (
      <section className="animate-rise pb-6">
        <PageSkeleton cards={4} />
      </section>
    )
  }

  return (
    <section className="animate-rise space-y-3 pb-6">
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs tracking-wide text-base-content/45 uppercase">Journal</p>
            <p className="mt-1 text-2xl font-bold tracking-tight">Historique des analyses</p>
            <p className="mt-1 text-sm text-base-content/55">{headline}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-base-content/40">Winrate paper</p>
            <p className="mono text-2xl font-semibold leading-none text-primary">
              {winrate != null ? `${winrate}%` : '—'}
            </p>
            <p className="mt-1 text-[10px] text-base-content/40">
              {decided} tranché{decided > 1 ? 's' : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <MiniStat label="Analyses" value={journal?.total_analyses ?? 0} accent />
          <MiniStat label="TP / SL" value={`${wins} / ${losses}`} />
          <MiniStat label="En cours" value={pending} />
        </div>

        {pending > 0 ? (
          <div className="mt-3 rounded-xl border border-warning/35 bg-warning/10 px-3 py-2.5 text-xs text-base-content/70">
            <strong className="text-base-content/85">{pending} PENDING</strong> — l’auto-évaluation
            tranche TP/SL (~15 min) pour faire avancer la fiabilité semi-auto. Tu peux aussi
            forcer ci-dessous.
          </div>
        ) : null}

        {reliability && !reliability.ready ? (
          <div className="mt-2 space-y-1.5">
            <p className="text-[10px] uppercase tracking-wide text-base-content/40">
              Progression semi-auto
            </p>
            {(reliability.checks || []).map((c) => {
              const need = Number(c.need) || 0
              const val = typeof c.value === 'number' ? c.value : Number(c.value) || 0
              const pct =
                c.id === 'winrate'
                  ? c.ok
                    ? 100
                    : Math.min(100, Math.round((val / (need || 50)) * 100))
                  : need > 0
                    ? Math.min(100, Math.round((val / need) * 100))
                    : 0
              return (
                <div key={c.id}>
                  <div className="mb-0.5 flex justify-between text-[10px] text-base-content/55">
                    <span>{c.label}</span>
                    <span className={c.ok ? 'text-success' : ''}>
                      {c.value ?? '—'}
                      {need ? ` / ${need}` : ''}
                    </span>
                  </div>
                  <progress
                    className={`progress h-1.5 w-full ${c.ok ? 'progress-success' : 'progress-warning'}`}
                    value={pct}
                    max={100}
                  />
                </div>
              )
            })}
          </div>
        ) : reliability?.ready ? (
          <p className="mt-2 text-xs text-success">Fiabilité OK — semi-auto peut trader seul.</p>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1"
            onClick={evaluate}
            disabled={busy}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Réévaluer TP/SL
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1"
            onClick={runAnalysis}
            disabled={loading}
          >
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : <Target className="size-4" />}
            Nouvelle analyse
          </button>
          <Link to="/bilan" className="btn btn-ghost btn-sm gap-1">
            Bilan
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>

      <WinrateWeekChart series={weekSeries} />

      {decided > 0 ? (
        <div className="rounded-2xl border border-base-300/70 bg-base-200/60 px-4 py-3">
          <p className="text-xs font-semibold tracking-wide text-base-content/45 uppercase">
            Résumé coach
          </p>
          <p className="mt-1 text-sm text-base-content/75">
            Sur les signaux BUY/SELL déjà jugés :{' '}
            <span className="font-medium text-success">{wins} TP</span>
            {' · '}
            <span className="font-medium text-error">{losses} SL</span>
            {journal?.expired ? (
              <>
                {' · '}
                <span className="text-base-content/55">{journal.expired} expirés</span>
              </>
            ) : null}
            . Tape une carte pour le détail complet.
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`btn btn-xs ${filter === f.id ? 'btn-primary' : 'btn-ghost border border-base-300'}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {OUTCOME_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`btn btn-xs ${
              outcomeFilter === f.id ? 'btn-secondary' : 'btn-ghost border border-base-300'
            }`}
            onClick={() => setOutcomeFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-base-300 px-4 py-10 text-center">
          <Inbox className="mx-auto mb-2 size-8 text-base-content/30" />
          <p className="text-sm text-base-content/55">
            {list.length === 0
              ? 'Journal vide — lance une analyse sur Signal pour commencer.'
              : 'Aucun élément pour ces filtres'}
          </p>
          <Link to="/signal" className="btn btn-primary btn-sm mt-3 gap-1">
            Aller au Signal
            <ArrowRight className="size-4" />
          </Link>
        </div>
      ) : (
        <div className="space-y-2.5">
          {rows.map((r) => (
            <JournalCard key={r.id} row={r} onOpen={() => setSelected(r)} />
          ))}
        </div>
      )}

      <JournalDetailSheet row={selectedLive} onClose={() => setSelected(null)} />

      <Panel title="Légende" icon={<BookOpen className="size-4 text-primary" />}>
        <ul className="space-y-1.5 text-sm text-base-content/65">
          <li>
            <strong className="text-base-content/80">Attendre (WAIT)</strong> — pas d’ordre proposé
          </li>
          <li>
            <strong className="text-success">TP touché</strong> — le take-profit aurait été atteint
          </li>
          <li>
            <strong className="text-error">SL touché</strong> — le stop-loss aurait sauté
          </li>
          <li>
            <strong className="text-base-content/80">Confiant → Labo</strong> — score |≥11| BUY/SELL
          </li>
        </ul>
      </Panel>
    </section>
  )
}

function JournalCard({ row, onOpen }) {
  const outcome = row.outcome || 'PENDING'
  const meta = outcomeMeta(outcome)
  const score = Number(row.score)
  const scoreLabel = Number.isFinite(score) ? (score > 0 ? `+${score}` : String(score)) : '—'
  const confident = isConfidentRow(row)

  return (
    <article className={`rounded-2xl border px-3.5 py-3 ${meta.tone}`}>
      <button type="button" className="w-full text-left" onClick={onOpen}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <SignalIcon signal={row.signal} />
              <span className={`badge badge-sm ${badgeClass(row.signal)}`}>
                {signalLabel(row.signal)}
              </span>
              <span className="text-sm font-medium">{row.symbole || 'EURUSDm'}</span>
              <span className={`badge badge-outline badge-sm ${meta.badge}`}>{meta.short}</span>
              {confident ? (
                <span className="badge badge-success badge-outline badge-sm">Confiant</span>
              ) : null}
            </div>
            <p className="mono mt-1 text-[10px] text-base-content/40">
              #{row.id} · {formatWhen(row.timestamp_utc)}
              {row.session ? ` · ${row.session}` : ''}
            </p>
          </div>
          <div className="flex items-start gap-1">
            <div className="text-right">
              <p className="mono text-lg font-semibold leading-none">{scoreLabel}</p>
              <p className="mt-0.5 text-[10px] text-base-content/40">score</p>
            </div>
            <ChevronRight className="mt-1 size-4 text-base-content/30" />
          </div>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-1.5">
          <Meta label="Entrée" value={fmtPrice(row.prix)} />
          <Meta label="SL" value={fmtPrice(row.stop_loss)} tone="text-error" />
          <Meta label="TP" value={fmtPrice(row.take_profit)} tone="text-success" />
        </div>

        <p className="mt-2 text-[11px] text-base-content/55">{meta.label} · Voir le détail</p>
      </button>

      {confident ? (
        <Link
          to="/labo"
          className="btn btn-ghost btn-xs mt-2 w-full justify-between text-primary"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="inline-flex items-center gap-1">
            <Beaker className="size-3.5" />
            Ouvrir Labo (suggestion live)
          </span>
          <ArrowRight className="size-3.5" />
        </Link>
      ) : null}
    </article>
  )
}

function Meta({ label, value, tone = '' }) {
  return (
    <div className="rounded-xl border border-base-300/50 bg-base-100/40 px-2 py-1.5">
      <p className="text-[9px] tracking-wide text-base-content/40 uppercase">{label}</p>
      <p className={`mono mt-0.5 text-[11px] font-medium ${tone}`}>{value}</p>
    </div>
  )
}

function SignalIcon({ signal }) {
  if (signal === 'BUY') return <TrendingUp className="size-3.5 text-success" />
  if (signal === 'SELL') return <TrendingDown className="size-3.5 text-error" />
  return <Clock3 className="size-3.5 text-warning" />
}

function fmtPrice(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toFixed(5)
}
