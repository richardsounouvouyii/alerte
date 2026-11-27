export default function Row({ label, value, valueClass = '' }) {
  return (
    <div className="grid grid-cols-[0.85fr_1.45fr] gap-2">
      <span className="text-base-content/45">{label}</span>
      <span className={`mono text-right text-[12px] break-all ${valueClass}`}>{value ?? '—'}</span>
    </div>
  )
}
