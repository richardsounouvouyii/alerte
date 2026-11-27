import { Clock3, TrendingDown, TrendingUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import Panel from '../ui/Panel'
import { badgeClass } from '../../lib/signal'

export default function SignalFeed({ journal, positions, openCount, floatPnl }) {
  const recent = (journal?.recent || []).slice(0, 6)

  return (
    <div className="space-y-3">
      <Panel title="Marché en direct">
        <div className="grid grid-cols-2 gap-2">
          <InfoCell label="Bid" value={positions?.bid?.toFixed?.(5) ?? '—'} />
          <InfoCell label="Ask" value={positions?.ask?.toFixed?.(5) ?? '—'} />
          <InfoCell label="Positions" value={String(openCount ?? 0)} />
          <InfoCell
            label="PnL flottant"
            value={Number(floatPnl || 0).toFixed(2)}
            tone={floatPnl >= 0 ? 'text-success' : 'text-error'}
          />
        </div>
      </Panel>

      <Panel title="Dernières analyses">
        {recent.length === 0 ? (
          <p className="text-sm text-base-content/50">
            Aucune analyse en journal. Lance une première lecture pour remplir l’historique.
          </p>
        ) : (
          <ul className="space-y-2">
            {recent.map((r) => (
              <li
                key={r.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-base-300/60 bg-base-100/35 px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <SignalMini signal={r.signal} />
                  <span className={`badge badge-sm ${badgeClass(r.signal)}`}>{r.signal}</span>
                </div>
                <span className="mono text-xs font-medium">
                  {r.score > 0 ? `+${r.score}` : r.score}
                </span>
                <span className="max-w-[35%] truncate text-right text-[11px] text-base-content/45">
                  {r.outcome || 'PENDING'}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Link to="/journal" className="btn btn-ghost btn-xs mt-3 w-full text-primary">
          Voir le journal complet
        </Link>
      </Panel>
    </div>
  )
}

function InfoCell({ label, value, tone = '' }) {
  return (
    <div className="rounded-xl border border-base-300/70 bg-base-100/35 px-3 py-2.5">
      <p className="text-[10px] text-base-content/40 uppercase">{label}</p>
      <p className={`mono mt-1 text-sm font-medium ${tone}`}>{value}</p>
    </div>
  )
}

function SignalMini({ signal }) {
  if (signal === 'BUY') return <TrendingUp className="size-3.5 text-success" />
  if (signal === 'SELL') return <TrendingDown className="size-3.5 text-error" />
  return <Clock3 className="size-3.5 text-warning" />
}
