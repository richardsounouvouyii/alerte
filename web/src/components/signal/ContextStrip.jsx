import { Newspaper } from 'lucide-react'
import Panel from '../ui/Panel'

export default function ContextStrip({ analysis }) {
  if (!analysis) return null

  const chips = [
    { label: 'Session', value: analysis.session?.name },
    { label: 'Killzone', value: analysis.killzone?.name },
    { label: 'News', value: analysis.news?.note },
    { label: 'Spread', value: analysis.spread?.spread_points },
    { label: 'POC', value: analysis.volume_profile?.poc },
    { label: 'Breaker', value: analysis.breaker?.type },
  ].filter((c) => c.value != null && c.value !== '')

  if (!chips.length) return null

  return (
    <Panel title="Contexte" icon={<Newspaper className="size-4 text-primary" />}>
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <div
            key={c.label}
            className="max-w-full rounded-xl border border-base-300/70 bg-base-100/40 px-2.5 py-1.5"
          >
            <p className="text-[9px] tracking-wide text-base-content/40 uppercase">{c.label}</p>
            <p className="mono max-w-[14rem] truncate text-[11px]">{String(c.value)}</p>
          </div>
        ))}
      </div>
    </Panel>
  )
}
