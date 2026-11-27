import { Activity, CandlestickChart, Wallet } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { fr } from 'date-fns/locale'
import StatTile from '../ui/StatTile'

export default function AccountSummary({
  account,
  positions,
  updatedAt,
  openCount,
  floatPnl,
  compact = false,
}) {
  if (compact) {
    return (
      <div>
        <div className="grid grid-cols-3 gap-0 overflow-hidden rounded-2xl border border-base-300/80 bg-base-200/70">
          <Mini
            icon={<Wallet className="size-3" />}
            label="Solde"
            value={account ? account.balance.toFixed(2) : '—'}
            unit={account?.currency || 'USD'}
            title="Argent sur le compte (hors PnL flottant des positions ouvertes)"
          />
          <Mini
            icon={<Activity className="size-3" />}
            label="Équité"
            value={account ? account.equity.toFixed(2) : '—'}
            unit={account?.currency || 'USD'}
            title="Équité = solde + profits/pertes flottants des positions ouvertes"
            border
          />
          <Mini
            icon={<CandlestickChart className="size-3" />}
            label="Bid"
            value={positions?.bid ? positions.bid.toFixed(5) : '—'}
            unit="vente"
            title="Bid = prix auquel tu peux vendre (SELL). Ask = prix d’achat."
          />
        </div>
        {updatedAt ? (
          <p className="mt-1.5 text-center text-[10px] text-base-content/35">
            MAJ {formatDistanceToNow(updatedAt, { addSuffix: true, locale: fr })}
            {openCount > 0 ? ` · ${openCount} pos · ${floatPnl.toFixed(2)}` : ''}
            {positions?.ask != null ? ` · Ask ${Number(positions.ask).toFixed(5)}` : ''}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        <StatTile
          icon={<Wallet className="size-3.5" />}
          label="Solde"
          value={account ? account.balance.toFixed(2) : '—'}
          hint={account?.currency || ''}
        />
        <StatTile
          icon={<Activity className="size-3.5" />}
          label="Équité"
          value={account ? account.equity.toFixed(2) : '—'}
          hint={account?.server?.replace('Exness-', '') || 'solde + PnL live'}
        />
        <StatTile
          icon={<CandlestickChart className="size-3.5" />}
          label="Bid (vente)"
          value={positions?.bid ? positions.bid.toFixed(5) : '—'}
          hint={
            positions?.ask
              ? `Ask (achat) ${positions.ask.toFixed(5)}`
              : positions?.symbol || 'EURUSDm'
          }
        />
      </div>

      {updatedAt ? (
        <p className="mt-2 text-center text-[11px] text-base-content/40">
          MAJ {formatDistanceToNow(updatedAt, { addSuffix: true, locale: fr })}
          {openCount > 0 ? ` · ${openCount} pos · ${floatPnl.toFixed(2)}` : ''}
        </p>
      ) : null}
    </div>
  )
}

function Mini({ icon, label, value, unit, title, border }) {
  return (
    <div
      title={title}
      className={`flex min-w-0 flex-col items-center px-2 py-2 text-center ${
        border ? 'border-x border-base-300/70' : ''
      }`}
    >
      <div className="mb-0.5 flex items-center gap-1 text-[9px] tracking-wide text-base-content/40 uppercase">
        {icon}
        {label}
      </div>
      <p className="mono text-xs font-semibold leading-none">{value}</p>
      <p className="mt-0.5 text-[9px] text-base-content/35">{unit}</p>
    </div>
  )
}
