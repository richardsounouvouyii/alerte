import { useState } from 'react'
import { FlaskConical, LoaderCircle, Play, ShieldCheck } from 'lucide-react'
import MiniStat from '../components/ui/MiniStat'
import Panel from '../components/ui/Panel'
import { getJson } from '../lib/api'
import { useToast } from '../context/ToastContext'

export default function BacktestPage() {
  const { showToast } = useToast()
  const [days, setDays] = useState(14)
  const [minScore, setMinScore] = useState(11)
  const [realistic, setRealistic] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  const run = async () => {
    setBusy(true)
    try {
      const data = await getJson(
        `/api/backtest?days=${days}&step=6&min_score=${minScore}&realistic=${realistic ? 1 : 0}`,
      )
      setResult(data)
      showToast(
        data.winrate_pct != null
          ? `Backtest OK · wr ${data.winrate_pct}% · ${data.trades} trades (paper)`
          : `Backtest OK · ${data.trades} trades (paper)`,
        { tone: 'info', duration: 4200 },
      )
    } catch (e) {
      showToast(e.message || 'Backtest impossible', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const skipped = result?.skipped || {}

  return (
    <section className="animate-rise space-y-3 pb-6">
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-2 flex items-center gap-2">
          <FlaskConical className="size-5 text-primary" />
          <div>
            <p className="text-xs tracking-wide text-base-content/45 uppercase">Lab</p>
            <p className="text-2xl font-bold tracking-tight">Backtest</p>
          </div>
        </div>
        <p className="text-sm text-base-content/55">
          Rejoue le <strong>même moteur</strong> que le live (~30 couches + COT) sur l’historique
          MT5 en <strong>paper</strong>. Aucun ordre réel — positions / LIMIT intacts.
        </p>
      </div>

      <div className="rounded-2xl border border-success/35 bg-success/10 px-3 py-2.5">
        <div className="flex items-start gap-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
          <p className="text-xs text-base-content/70">
            Lecture seule. Même si le wr est bon, ce n’est <strong>pas</strong> encore assez pour
            l’auto-trade sans toi.
          </p>
        </div>
      </div>

      <Panel title="Paramètres">
        <div className="grid grid-cols-2 gap-3">
          <label className="form-control">
            <span className="mb-1 text-[10px] text-base-content/45">Jours</span>
            <select
              className="select select-bordered select-sm"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value={7}>7</option>
              <option value={14}>14</option>
              <option value={21}>21</option>
              <option value={30}>30</option>
            </select>
          </label>
          <label className="form-control">
            <span className="mb-1 text-[10px] text-base-content/45">Score min</span>
            <select
              className="select select-bordered select-sm"
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
            >
              <option value={8}>8 (plus de trades)</option>
              <option value={11}>11 (confiant)</option>
              <option value={14}>14 (seuil Live)</option>
            </select>
          </label>
        </div>
        <label className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-base-300/60 px-3 py-2 text-sm">
          <span>
            Filtres réalistes
            <span className="mt-0.5 block text-[10px] text-base-content/45">
              session + news + spread paper
            </span>
          </span>
          <input
            type="checkbox"
            className="toggle toggle-primary toggle-sm"
            checked={realistic}
            onChange={(e) => setRealistic(e.target.checked)}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary btn-sm mt-3 w-full gap-2"
          disabled={busy}
          onClick={run}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}
          Lancer le backtest
        </button>
      </Panel>

      {result ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <MiniStat label="Trades" value={result.trades} accent />
            <MiniStat
              label="Winrate"
              value={result.winrate_pct != null ? `${result.winrate_pct}%` : '—'}
            />
            <MiniStat label="PnL pips" value={result.pnl_pips ?? '—'} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <MiniStat label="Wins" value={result.wins} />
            <MiniStat label="Losses" value={result.losses} />
            <MiniStat label="No fill" value={result.no_fill} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <MiniStat label="Expirés" value={result.expired ?? 0} />
            <MiniStat label="Skip session" value={skipped.session ?? 0} />
            <MiniStat label="Skip news" value={skipped.news ?? 0} />
          </div>
          <p className="text-[11px] text-base-content/50">
            {result.engine_aligned
              ? `Moteur aligné live · ${result.layers_count ?? '—'} couches`
              : 'Moteur simplifié'}
            {result.realistic
              ? ` · réaliste · spread ${result.spread_pips ?? '—'} p`
              : ' · filtres off'}
            {result.live_only_skipped?.length
              ? ` · hors live-only : ${result.live_only_skipped.join(', ')}`
              : ''}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <MiniStat label="Skip COT" value={skipped.cot ?? 0} />
            <MiniStat label="Skip score" value={skipped.score ?? 0} />
            <MiniStat label="Scans" value={result.signals_scanned ?? 0} />
          </div>

          <Panel title="Derniers trades paper">
            {(result.recent || []).length === 0 ? (
              <p className="text-xs text-base-content/50">Aucun trade sur cette période.</p>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto">
                {[...(result.recent || [])].reverse().map((t, i) => (
                  <div
                    key={`${t.time}-${i}`}
                    className="rounded-lg border border-base-300/50 bg-base-100/40 px-2.5 py-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="badge badge-xs badge-outline">{t.signal}</span>
                      <span
                        className={`badge badge-xs ${
                          t.status === 'TP_HIT'
                            ? 'badge-success'
                            : t.status === 'SL_HIT'
                              ? 'badge-error'
                              : 'badge-ghost'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <p className="mono mt-0.5 text-[10px] text-base-content/55">
                      {String(t.time || '').slice(0, 16)} · {t.order_type} · score {t.score}
                      {t.pnl_pips != null ? ` · ${t.pnl_pips} p` : ''}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </>
      ) : null}
    </section>
  )
}
