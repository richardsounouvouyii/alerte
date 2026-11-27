import { Shield } from 'lucide-react'
import Panel from '../ui/Panel'

export default function PlanCard({ plan }) {
  if (!plan) return null

  const cells = [
    { label: 'Lot', value: plan.lot ?? '—' },
    {
      label: 'Risque',
      value:
        plan.risk_percent != null
          ? `${plan.risk_percent}% · ${plan.risk_amount ?? '—'} ${plan.currency || ''}`.trim()
          : '—',
    },
    { label: 'Ordre', value: plan.ordre_type || 'aucun' },
    { label: 'Entrée', value: plan.ordre_prix ?? '—' },
    { label: 'SL', value: plan.ordre_sl ?? '—' },
    { label: 'TP', value: plan.ordre_tp ?? '—' },
  ]

  return (
    <Panel title="Plan de trade" icon={<Shield className="size-4 text-primary" />}>
      <div className="grid grid-cols-2 gap-2">
        {cells.map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-base-300/70 bg-base-100/35 px-3 py-2.5"
          >
            <p className="text-[10px] tracking-wide text-base-content/40 uppercase">{c.label}</p>
            <p className="mono mt-1 text-[12px] font-medium break-all">{c.value}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-center text-[11px] text-base-content/40">
        Lecture seule — aucun ordre envoyé
      </p>
    </Panel>
  )
}
