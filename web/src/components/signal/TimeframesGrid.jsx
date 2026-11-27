import { CandlestickChart } from 'lucide-react'
import Panel from '../ui/Panel'

export default function TimeframesGrid({ timeframes }) {
  if (!timeframes) return null

  return (
    <Panel title="Timeframes" icon={<CandlestickChart className="size-4 text-primary" />}>
      <div className="grid grid-cols-3 gap-2">
        {Object.entries(timeframes).map(([tf, data]) => (
          <div key={tf} className="rounded-xl border border-base-300/80 bg-base-100/40 p-2.5">
            <p className="text-[10px] tracking-wide text-base-content/45 uppercase">{tf}</p>
            <p className="mono mt-1 text-sm font-medium">
              {data.price?.toFixed?.(5) ?? data.price}
            </p>
            <p className="mt-1 text-[10px] text-base-content/55">{data.dow || '—'}</p>
            <p className="mono text-[10px] text-base-content/40">
              RSI {data.rsi != null ? Number(data.rsi).toFixed(1) : '—'}
            </p>
          </div>
        ))}
      </div>
    </Panel>
  )
}
