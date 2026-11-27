export default function MiniStat({ label, value, accent = false }) {
  return (
    <div className="rounded-2xl border border-base-300/90 bg-base-200/75 px-2 py-3 text-center">
      <p className="text-[10px] text-base-content/45">{label}</p>
      <p className={`mono mt-1 text-xl font-semibold ${accent ? 'text-primary' : ''}`}>{value}</p>
    </div>
  )
}
