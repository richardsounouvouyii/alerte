import { ArrowDown, ArrowUp, Minus } from 'lucide-react'
import { badgeClass } from '../../lib/signal'

const SIGNAL_LABEL = {
  BUY: 'BUY',
  SELL: 'SELL',
  WAIT: 'Attendre',
}

/** Affiche jusqu’à 3 scores récents + tendance vs la puce précédente. */
export default function RecentScoreChips({ recent = [], current }) {
  const rows = []

  if (current?.score != null) {
    rows.push({
      id: 'current',
      score: Number(current.score),
      signal: current.action || current.signal || 'WAIT',
      current: true,
    })
  }

  for (const r of recent || []) {
    if (rows.length >= 3) break
    if (r.score == null) continue
    if (current?.journal_id != null && r.id === current.journal_id) continue
    rows.push({
      id: `j-${r.id}`,
      score: Number(r.score),
      signal: r.signal || 'WAIT',
      current: false,
    })
  }

  let trend = null
  if (rows.length >= 2 && rows[0].current) {
    const delta = rows[0].score - rows[1].score
    if (delta > 0) trend = 'up'
    else if (delta < 0) trend = 'down'
    else trend = 'flat'
  }

  const slots = [...rows]
  while (slots.length < 3) {
    slots.push({ id: `empty-${slots.length}`, empty: true })
  }

  return (
    <div className="mt-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-[10px] tracking-wide text-base-content/40 uppercase">
          3 derniers scores
        </p>
        {trend ? <TrendBadge trend={trend} /> : null}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {slots.map((c) => {
          if (c.empty) {
            return (
              <span
                key={c.id}
                className="flex items-center justify-center rounded-xl border border-dashed border-base-300 px-2 py-2 text-[11px] text-base-content/30"
              >
                —
              </span>
            )
          }
          const scoreLabel = c.score > 0 ? `+${c.score}` : String(c.score)
          return (
            <span
              key={c.id}
              title={
                c.signal === 'WAIT'
                  ? 'WAIT = pas de trade : le modèle attend un meilleur setup'
                  : c.signal === 'BUY'
                    ? 'Signal d’achat'
                    : 'Signal de vente'
              }
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 mono text-[11px] transition-all duration-500 ${
                c.current
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'border-base-300/80 bg-base-100/40 text-base-content/70'
              }`}
            >
              <span className={`badge badge-xs ${badgeClass(c.signal)}`}>
                {SIGNAL_LABEL[c.signal] || c.signal}
              </span>
              <span className="font-semibold">{scoreLabel}</span>
            </span>
          )
        })}
      </div>
      <p className="mt-1.5 text-[10px] leading-snug text-base-content/35">
        <span className="font-medium text-base-content/45">Attendre (WAIT)</span> = aucun ordre
        BUY/SELL : confluence trop faible ou conditions pas nettes.
      </p>
    </div>
  )
}

function TrendBadge({ trend }) {
  if (trend === 'up') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-success/30 bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">
        <ArrowUp className="size-3" />
        en hausse
      </span>
    )
  }
  if (trend === 'down') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded-md border border-error/30 bg-error/10 px-1.5 py-0.5 text-[10px] font-medium text-error">
        <ArrowDown className="size-3" />
        en baisse
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-0.5 rounded-md border border-base-300 bg-base-100/50 px-1.5 py-0.5 text-[10px] font-medium text-base-content/50">
      <Minus className="size-3" />
      stable
    </span>
  )
}
