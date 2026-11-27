const STEPS = [
  { id: 'preview', label: 'Confirmer' },
  { id: 'dry', label: 'Simuler' },
  { id: 'live', label: 'Live' },
]

/** Parcours Trade : Confirmer → Simuler (papier) → Live (MT5). */
export default function TradeSteps({ active = 'preview' }) {
  const activeIdx = Math.max(
    0,
    STEPS.findIndex((s) => s.id === active),
  )

  return (
    <div className="space-y-1.5">
      <p className="text-center text-[10px] text-base-content/45">
        1 Confirmer → 2 Simuler → 3 Live (mdp + slide)
      </p>
      <ol className="grid grid-cols-3 gap-2">
        {STEPS.map((step, i) => {
          const done = i < activeIdx
          const current = i === activeIdx
          return (
            <li
              key={step.id}
              className={`rounded-xl border px-2 py-2 text-center ${
                current
                  ? step.id === 'live'
                    ? 'border-error/50 bg-error/10'
                    : 'border-primary/50 bg-primary/10'
                  : done
                    ? 'border-success/40 bg-success/10'
                    : 'border-base-300/70 bg-base-100/30'
              }`}
            >
              <p className="mono text-[10px] text-base-content/45">{i + 1}</p>
              <p
                className={`text-xs font-medium ${
                  current ? (step.id === 'live' ? 'text-error' : 'text-primary') : ''
                }`}
              >
                {step.label}
              </p>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
