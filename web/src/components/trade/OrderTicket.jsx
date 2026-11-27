import { badgeClass, signalCardClass } from '../../lib/signal'
import { confidenceLabel, estimateRiskAmount, riskReward, toPips } from '../../lib/tradeMath'

export default function OrderTicket({
  action = 'WAIT',
  symbol = 'EURUSDm',
  score,
  draft,
  plan,
  currency = 'USD',
  confident = false,
}) {
  const conf = confidenceLabel(score)
  const rr = riskReward(draft?.price, draft?.sl, draft?.tp)
  const risk = estimateRiskAmount({
    entry: draft?.price,
    sl: draft?.sl,
    volume: draft?.volume,
    plan,
  })
  const slPips = toPips(draft?.price, draft?.sl)
  const tpPips = toPips(draft?.price, draft?.tp)
  const isBuy = action === 'BUY' || String(draft?.ordre_type || '').startsWith('BUY')

  return (
    <div className={`rounded-3xl border p-4 transition-colors ${signalCardClass(action)}`}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`badge ${badgeClass(action)}`}>{action}</span>
            <span className="text-sm font-semibold">{symbol}</span>
            {confident ? (
              <span className="badge badge-outline badge-sm border-success/50 text-success">
                Setup prêt
              </span>
            ) : null}
          </div>
          <p className={`mt-1 text-[11px] ${conf.tone}`}>
            Confiance {conf.label}
            {score != null ? ` · score ${score > 0 ? `+${score}` : score}` : ''}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10px] text-base-content/45">Lot</p>
          <p className="mono text-2xl font-semibold leading-none">{draft?.volume ?? '—'}</p>
        </div>
      </div>

      <div className="mb-3 grid grid-cols-3 gap-2">
        <Big label="Prix" value={fmt5(draft?.price)} />
        <Big label="SL" value={fmt5(draft?.sl)} tone="text-error" sub={slPips != null ? `${slPips} p` : null} />
        <Big label="TP" value={fmt5(draft?.tp)} tone="text-success" sub={tpPips != null ? `${tpPips} p` : null} />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Type" value={draft?.ordre_type || '—'} />
        <Stat label="R:R" value={rr != null ? `1 : ${rr}` : '—'} />
        <Stat
          label="Risque"
          value={risk != null ? `≈ ${risk} ${currency}` : '—'}
          tone={isBuy ? 'text-warning' : 'text-warning'}
        />
      </div>
    </div>
  )
}

function Big({ label, value, tone = '', sub }) {
  return (
    <div className="rounded-2xl border border-base-300/50 bg-base-100/35 px-2.5 py-2">
      <p className="text-[9px] tracking-wide text-base-content/40 uppercase">{label}</p>
      <p className={`mono mt-1 text-sm font-semibold ${tone}`}>{value}</p>
      {sub ? <p className="mono text-[10px] text-base-content/40">{sub}</p> : null}
    </div>
  )
}

function Stat({ label, value, tone = '' }) {
  return (
    <div className="rounded-xl bg-base-100/40 px-2 py-2 text-center">
      <p className="text-[9px] text-base-content/40">{label}</p>
      <p className={`mono mt-0.5 text-[11px] font-medium break-all ${tone}`}>{value}</p>
    </div>
  )
}

function fmt5(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toFixed(5)
}
