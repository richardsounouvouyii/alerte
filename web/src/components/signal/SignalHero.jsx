import { useEffect, useState } from 'react'
import { CandlestickChart, LoaderCircle, RefreshCw, Sparkles } from 'lucide-react'
import { badgeClass, signalCardClass } from '../../lib/signal'
import RecentScoreChips from './RecentScoreChips'
import ScoreGauge from './ScoreGauge'
import SignalIcon from './SignalIcon'

export default function SignalHero({
  analysis,
  loading,
  onAnalyze,
  bid,
  ask,
  recentScores,
}) {
  const ready = Boolean(analysis)
  const action = analysis?.action || 'WAIT'
  const [pulse, setPulse] = useState(false)
  const [prevAction, setPrevAction] = useState(action)

  useEffect(() => {
    if (!ready) return
    if (prevAction !== action) {
      setPulse(true)
      setPrevAction(action)
      const t = setTimeout(() => setPulse(false), 700)
      return () => clearTimeout(t)
    }
  }, [action, prevAction, ready])

  if (!ready) {
    return (
      <div className="overflow-hidden rounded-3xl border border-base-300/90 bg-base-200/80 transition-colors duration-500">
        <div className="border-b border-base-300/70 bg-gradient-to-br from-primary/10 via-transparent to-secondary/5 px-4 py-5">
          <div className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-primary/15 text-primary">
            <Sparkles className="size-5" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Pas encore de verdict</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-base-content/55">
            Lance l’analyse multi-méthodes pour afficher le score, le plan et les points
            haussiers / baissiers.
          </p>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between rounded-2xl border border-base-300/70 bg-base-100/40 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs text-base-content/50">
              <CandlestickChart className="size-3.5" />
              Prix live
            </div>
            <div className="mono text-right text-sm">
              <span className="font-medium">{bid ? Number(bid).toFixed(5) : '—'}</span>
              <span className="ml-2 text-[10px] text-base-content/40">
                ask {ask ? Number(ask).toFixed(5) : '—'}
              </span>
            </div>
          </div>

          <RecentScoreChips recent={recentScores} />

          <button
            type="button"
            className="btn btn-primary h-12 w-full gap-2"
            onClick={onAnalyze}
            disabled={loading}
          >
            {loading ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {loading ? 'Analyse en cours…' : 'Lancer une analyse'}
          </button>
        </div>
      </div>
    )
  }

  const bull = analysis.points_haussiers?.length ?? 0
  const bear = analysis.points_baissiers?.length ?? 0

  return (
    <div
      className={`signal-card overflow-hidden rounded-3xl border transition-all duration-500 ease-out ${signalCardClass(action)} ${
        pulse ? 'signal-pulse' : ''
      }`}
    >
      <div className="p-4 pb-3">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="mono text-[11px] tracking-wide text-base-content/45 uppercase">
              {analysis.symbole || 'EURUSDm'}
            </p>
            <p
              key={action}
              className="mt-1 animate-verdict text-3xl font-extrabold tracking-tight"
            >
              {action === 'WAIT' ? 'Attendre' : action}
            </p>
          </div>
          <span
            key={`badge-${action}`}
            className={`badge badge-lg gap-1 transition-all duration-500 ${badgeClass(action)} ${
              pulse ? 'scale-110' : 'scale-100'
            }`}
          >
            <SignalIcon action={action} className="size-3.5" />
            {action}
          </span>
        </div>

        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-[11px] text-base-content/45">Score confluence</p>
            <p
              key={analysis.score}
              className="mono animate-verdict text-4xl font-semibold leading-none tracking-tight"
            >
              {analysis.score > 0 ? `+${analysis.score}` : analysis.score}
            </p>
          </div>
          <div className="flex gap-2">
            <Chip tone="success" label={`${bull} hauss.`} />
            <Chip tone="error" label={`${bear} baiss.`} />
          </div>
        </div>

        <ScoreGauge score={analysis.score} ready action={action} pulse={pulse} />

        <RecentScoreChips recent={recentScores} current={analysis} />

        <p className="mt-3 text-sm leading-relaxed text-base-content/70">{analysis.summary}</p>

        {analysis.action_ligne ? (
          <div className="mt-3 rounded-2xl border border-base-300/60 bg-base-100/50 p-3 mono text-[11px] leading-relaxed text-base-content/75">
            {analysis.action_ligne}
          </div>
        ) : null}
      </div>

      <div className="border-t border-base-300/50 px-4 py-3">
        <button
          type="button"
          className="btn btn-ghost btn-sm w-full gap-2 text-base-content/70"
          onClick={onAnalyze}
          disabled={loading}
        >
          {loading ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          {loading ? 'Mise à jour…' : 'Relancer l’analyse'}
        </button>
      </div>
    </div>
  )
}

function Chip({ tone, label }) {
  const cls =
    tone === 'success'
      ? 'border-success/30 bg-success/10 text-success'
      : 'border-error/30 bg-error/10 text-error'
  return (
    <span className={`rounded-lg border px-2 py-1 text-[11px] font-medium ${cls}`}>{label}</span>
  )
}
