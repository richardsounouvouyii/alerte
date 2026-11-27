export default function StatTile({ icon, label, value, hint }) {
  return (
    <div className="rounded-2xl border border-base-300/90 bg-base-200/75 p-3">
      <div className="mb-1 flex items-center gap-1 text-[11px] text-base-content/45">
        {icon} {label}
      </div>
      <p className="mono text-sm font-medium tracking-tight">{value}</p>
      <p className="mt-0.5 truncate text-[10px] text-base-content/40">{hint}</p>
    </div>
  )
}
