import { Link } from 'react-router-dom'
import { Activity, ArrowRight } from 'lucide-react'
import PnlSparkline from '../positions/PnlSparkline'
import usePnlSeries from '../../hooks/usePnlSeries'

export default function LivePositionsWatch({ positions = [], currency = 'USD' }) {
  const seriesMap = usePnlSeries(positions)

  if (!positions.length) {
    return (
      <div className="rounded-2xl border border-dashed border-base-300 px-4 py-6 text-center">
        <Activity className="mx-auto mb-2 size-6 text-base-content/30" />
        <p className="text-sm text-base-content/55">Aucune position ouverte à suivre</p>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {positions.map((p) => {
        const profit = Number(p.profit || 0)
        const win = profit >= 0
        const series = seriesMap[String(p.ticket)] || [profit]
        return (
          <div
            key={p.ticket}
            className="rounded-2xl border border-base-300/70 bg-base-100/40 px-3 py-3"
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`badge badge-sm ${p.type === 'BUY' ? 'badge-success' : 'badge-error'}`}>
                    {p.type}
                  </span>
                  <span className="text-sm font-medium">{p.symbol}</span>
                </div>
                <p className="mono mt-0.5 text-[10px] text-base-content/40">
                  #{p.ticket}
                  {p.pips != null ? ` · ${p.pips > 0 ? '+' : ''}${p.pips} pips` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className={`mono text-lg font-semibold leading-none ${win ? 'text-success' : 'text-error'}`}>
                  {win ? '+' : ''}
                  {profit.toFixed(2)}
                </p>
                <p className="text-[10px] text-base-content/40">{currency}</p>
              </div>
            </div>

            <div className="mb-2 flex items-end justify-between gap-3">
              <div className="grid flex-1 grid-cols-3 gap-1.5 text-[10px]">
                <Mini label="Entrée" value={num5(p.price_open)} />
                <Mini label="Courant" value={num5(p.price_current)} />
                <Mini label="SL→TP" value={`${p.sl || '—'} → ${p.tp || '—'}`} />
              </div>
              <PnlSparkline points={series} width={100} height={32} />
            </div>

            <ProgressBar position={p} />
          </div>
        )
      })}

      <Link to="/positions" className="btn btn-ghost btn-sm w-full gap-2">
        Détail positions
        <ArrowRight className="size-4" />
      </Link>
    </div>
  )
}

function Mini({ label, value }) {
  return (
    <div className="rounded-lg bg-base-200/60 px-1.5 py-1">
      <p className="text-base-content/40">{label}</p>
      <p className="mono truncate font-medium">{value}</p>
    </div>
  )
}

function ProgressBar({ position }) {
  const open = Number(position.price_open)
  const now = Number(position.price_current)
  const sl = Number(position.sl) || null
  const tp = Number(position.tp) || null
  if (!open || !now) return null

  const isBuy = position.type === 'BUY'
  const risk = sl ? Math.abs(open - sl) : null
  const reward = tp ? Math.abs(tp - open) : null
  const move = isBuy ? now - open : open - now

  let pct = 50
  let side = 'flat'
  if (reward && move >= 0) {
    pct = Math.min(100, Math.max(0, (move / reward) * 100))
    side = 'tp'
  } else if (risk && move < 0) {
    pct = Math.min(100, Math.max(0, (Math.abs(move) / risk) * 100))
    side = 'sl'
  }

  return (
    <div>
      <div className="mb-1 flex justify-between text-[10px] text-base-content/40">
        <span>Évolution vers {side === 'sl' ? 'SL' : side === 'tp' ? 'TP' : 'neutre'}</span>
        <span>{pct.toFixed(0)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-base-300/50">
        <div
          className={`h-full rounded-full transition-all duration-500 ${
            side === 'sl' ? 'bg-error' : side === 'tp' ? 'bg-success' : 'bg-warning'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function num5(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toFixed(5)
}
