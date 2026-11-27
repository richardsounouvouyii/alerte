import { ChevronRight } from 'lucide-react'
import PnlSparkline from './PnlSparkline'

function distPips(from, to) {
  if (from == null || to == null || !Number(from) || !Number(to)) return null
  return Math.abs(Number(to) - Number(from)) * 10000
}

function progressToTargets(position) {
  const open = Number(position.price_open)
  const now = Number(position.price_current)
  const sl = Number(position.sl) || null
  const tp = Number(position.tp) || null
  if (!open || !now) return { pct: 50, side: 'flat' }

  const isBuy = position.type === 'BUY'
  const risk = sl ? Math.abs(open - sl) : null
  const reward = tp ? Math.abs(tp - open) : null
  const move = isBuy ? now - open : open - now

  if (reward && move >= 0) {
    return { pct: Math.min(100, Math.max(0, (move / reward) * 100)), side: 'tp' }
  }
  if (risk && move < 0) {
    return { pct: Math.min(100, Math.max(0, (Math.abs(move) / risk) * 100)), side: 'sl' }
  }
  return { pct: 50, side: 'flat' }
}

export default function PositionCard({
  position,
  series = [],
  currency = 'USD',
  manageHint = null,
  onOpen,
}) {
  const profit = Number(position.profit || 0)
  const win = profit >= 0
  const slPips = position.sl_pips ?? distPips(position.price_current, position.sl)
  const tpPips = position.tp_pips ?? distPips(position.price_current, position.tp)
  const progress = progressToTargets(position)
  const pips = position.pips

  return (
    <article className="rounded-2xl border border-base-300/80 bg-base-200/80 p-4">
      <button type="button" className="w-full text-left" onClick={() => onOpen?.(position)}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <span className={`badge ${position.type === 'BUY' ? 'badge-success' : 'badge-error'}`}>
                {position.type}
              </span>
              <span className="text-sm font-medium">{position.symbol || 'EURUSDm'}</span>
              {manageHint?.needs_update ? (
                <span
                  className={`badge badge-xs ${
                    String(manageHint.kind || '').startsWith('adverse')
                      ? 'badge-error'
                      : manageHint.kind === 'tp_extend'
                        ? 'badge-primary'
                        : 'badge-success'
                  }`}
                >
                  {manageHint.kind === 'tp_extend'
                    ? 'TP+'
                    : manageHint.kind === 'partial'
                      ? '50%'
                      : manageHint.kind === 'trail'
                        ? 'Trail'
                        : manageHint.kind === 'breakeven'
                          ? 'BE'
                          : 'SL↓'}
                </span>
              ) : null}
            </div>
            <p className="mono text-[11px] text-base-content/40">
              #{position.ticket}
              {pips != null ? ` · ${pips > 0 ? '+' : ''}${pips} pips` : ''}
            </p>
          </div>
          <div className="text-right">
            <p className={`mono text-xl font-semibold leading-none ${win ? 'text-success' : 'text-error'}`}>
              {win ? '+' : ''}
              {profit.toFixed(2)}
            </p>
            <p className="mt-1 text-[10px] text-base-content/40">{currency}</p>
          </div>
        </div>

        <div className="mb-3 grid grid-cols-[1fr_auto] items-end gap-3">
          <div className="grid grid-cols-3 gap-2">
            <Metric label="Vol" value={position.volume} />
            <Metric label="Entrée" value={Number(position.price_open).toFixed(5)} />
            <Metric label="Courant" value={Number(position.price_current).toFixed(5)} />
          </div>
          <PnlSparkline points={series} width={110} height={36} />
        </div>

        <div className="mb-2">
          <div className="mb-1 flex justify-between text-[10px] text-base-content/45">
            <span>Vers {progress.side === 'sl' ? 'SL' : 'TP'}</span>
            <span>{progress.pct.toFixed(0)}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-base-100/80">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                progress.side === 'sl'
                  ? 'bg-error'
                  : progress.side === 'tp'
                    ? 'bg-success'
                    : 'bg-warning'
              }`}
              style={{ width: `${progress.pct}%` }}
            />
          </div>
        </div>

        <div className="flex justify-between border-t border-base-300/70 pt-2.5 mono text-[11px]">
          <span className="text-error/90">
            SL {position.sl || '—'}
            {slPips != null ? <span className="text-base-content/40"> · {slPips} p</span> : null}
          </span>
          <span className="text-success/90">
            TP {position.tp || '—'}
            {tpPips != null ? <span className="text-base-content/40"> · {tpPips} p</span> : null}
          </span>
        </div>
      </button>

      <button
        type="button"
        className="btn btn-ghost btn-sm mt-3 w-full justify-between text-primary"
        onClick={() => onOpen?.(position)}
      >
        Voir le détail
        <ChevronRight className="size-4" />
      </button>
    </article>
  )
}

function Metric({ label, value }) {
  return (
    <div className="rounded-xl border border-base-300/60 bg-base-100/35 px-2 py-1.5">
      <p className="text-[9px] tracking-wide text-base-content/40 uppercase">{label}</p>
      <p className="mono mt-0.5 text-[11px] font-medium">{value}</p>
    </div>
  )
}
