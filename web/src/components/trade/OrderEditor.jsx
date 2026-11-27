import { clampLot, estimateRiskAmount } from '../../lib/tradeMath'

export default function OrderEditor({ draft, onChange, plan, currency = 'USD', disabled }) {
  const risk = estimateRiskAmount({
    entry: draft.price,
    sl: draft.sl,
    volume: draft.volume,
    plan,
  })

  const set = (key, value) => onChange?.({ ...draft, [key]: value })

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1 flex items-end justify-between">
          <label className="text-xs text-base-content/55" htmlFor="lot-slider">
            Lot
          </label>
          <span className="mono text-sm font-semibold">{draft.volume}</span>
        </div>
        <input
          id="lot-slider"
          type="range"
          min={0.01}
          max={0.05}
          step={0.01}
          value={draft.volume}
          disabled={disabled}
          className="range range-primary range-sm"
          onChange={(e) => set('volume', clampLot(e.target.value))}
        />
        <div className="mt-1 flex justify-between text-[10px] text-base-content/35">
          <span>0.01</span>
          <span>risque live ≈ {risk != null ? `${risk} ${currency}` : '—'}</span>
          <span>0.05</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field
          label="Stop Loss"
          value={draft.sl}
          disabled={disabled}
          onChange={(v) => set('sl', v)}
        />
        <Field
          label="Take Profit"
          value={draft.tp}
          disabled={disabled}
          onChange={(v) => set('tp', v)}
        />
        <Field
          label="Prix entrée"
          value={draft.price}
          disabled={disabled}
          onChange={(v) => set('price', v)}
        />
        <div className="rounded-xl border border-base-300/70 bg-base-100/35 px-3 py-2">
          <p className="text-[10px] text-base-content/40">Type</p>
          <p className="mono mt-1 text-sm font-medium">{draft.ordre_type || '—'}</p>
        </div>
      </div>
    </div>
  )
}

function Field({ label, value, onChange, disabled }) {
  return (
    <label className="rounded-xl border border-base-300/70 bg-base-100/35 px-3 py-2">
      <span className="text-[10px] text-base-content/40">{label}</span>
      <input
        type="number"
        step="0.00001"
        className="input input-ghost input-sm mono mt-0.5 h-8 w-full px-0"
        value={value ?? ''}
        disabled={disabled}
        onChange={(e) => {
          const n = Number(e.target.value)
          onChange(Number.isFinite(n) ? n : e.target.value)
        }}
      />
    </label>
  )
}
