import { scoreBarTone } from '../../lib/signal'

/** Jauge bipolaire : 0 au centre, négatif à gauche, positif à droite. */
export default function ScoreGauge({ score, ready = true, pulse = false }) {
  const n = ready && score != null && !Number.isNaN(Number(score)) ? Number(score) : 0
  const clamped = Math.max(-20, Math.min(20, n))
  const leftPct = ((clamped + 20) / 40) * 100

  return (
    <div className="mt-4">
      <div className="relative h-2.5 rounded-full bg-base-100/80">
        <div className="absolute inset-y-0 left-1/2 w-px bg-base-content/25" />
        {ready ? (
          <div
            className={`absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-base-100 shadow-md transition-all duration-700 ease-out ${scoreBarTone(score)} ${
              pulse ? 'scale-150' : 'scale-100'
            }`}
            style={{ left: `${leftPct}%` }}
          />
        ) : (
          <div className="absolute inset-y-0 left-1/2 w-8 -translate-x-1/2 rounded-full bg-base-content/15" />
        )}
      </div>
      <div className="mt-1.5 flex justify-between mono text-[10px] text-base-content/35">
        <span>SELL</span>
        <span>0</span>
        <span>BUY</span>
      </div>
    </div>
  )
}
