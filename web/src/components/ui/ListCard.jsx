export default function ListCard({ title, icon, items, tone = 'neutral' }) {
  const list = items?.length ? items : ['aucun']
  const toneClass =
    tone === 'success'
      ? 'border-success/25'
      : tone === 'error'
        ? 'border-error/25'
        : 'border-base-300/80'

  return (
    <div className={`rounded-2xl border bg-base-200/80 p-4 ${toneClass}`}>
      <div className="mb-2 flex items-center gap-2 text-base font-semibold">
        {icon}
        {title}
      </div>
      <ul className="space-y-1.5 text-sm text-base-content/65">
        {list.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="mt-2 size-1 shrink-0 rounded-full bg-base-content/35" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
