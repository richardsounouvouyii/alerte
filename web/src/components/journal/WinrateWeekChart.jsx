/** Mini graphique winrate paper sur 7 jours (SVG, sans Recharts). */
export default function WinrateWeekChart({ series = [] }) {
  const width = 320
  const height = 96
  const padX = 8
  const padY = 12
  const n = Math.max(series.length, 1)
  const gap = 6
  const barW = (width - padX * 2 - gap * (n - 1)) / n
  const maxY = 100

  const points = series.map((d, i) => {
    const wr = d.winrate
    const has = wr != null && d.decided > 0
    const h = has ? (wr / maxY) * (height - padY * 2) : 4
    const x = padX + i * (barW + gap)
    const y = height - padY - h
    return { ...d, x, y, h, has, i }
  })

  const lastWith = [...points].reverse().find((p) => p.has)
  const avg =
    points.filter((p) => p.has).length === 0
      ? null
      : Math.round(
          (points.filter((p) => p.has).reduce((s, p) => s + p.winrate, 0) /
            points.filter((p) => p.has).length) *
            10,
        ) / 10

  return (
    <div className="rounded-2xl border border-base-300/70 bg-base-200/60 p-3">
      <div className="mb-2 flex items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold tracking-wide text-base-content/45 uppercase">
            Winrate 7 jours
          </p>
          <p className="mt-0.5 text-xs text-base-content/50">
            TP vs SL paper (jours sans trade = barre vide)
          </p>
        </div>
        <div className="text-right">
          <p className="mono text-lg font-semibold leading-none text-primary">
            {avg != null ? `${avg}%` : '—'}
          </p>
          <p className="text-[10px] text-base-content/40">moy. active</p>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="h-24 w-full" role="img" aria-label="Winrate 7 jours">
        <line
          x1={padX}
          y1={height - padY}
          x2={width - padX}
          y2={height - padY}
          stroke="currentColor"
          className="text-base-content/15"
          strokeWidth="1"
        />
        {points.map((p) => (
          <g key={p.day}>
            <rect
              x={p.x}
              y={p.y}
              width={barW}
              height={p.h}
              rx="4"
              className={p.has ? (p.winrate >= 50 ? 'fill-success/70' : 'fill-error/60') : 'fill-base-content/10'}
            />
            <text
              x={p.x + barW / 2}
              y={height - 2}
              textAnchor="middle"
              className="fill-base-content/40"
              style={{ fontSize: 9 }}
            >
              {p.day?.slice(8, 10)}
            </text>
          </g>
        ))}
        {lastWith ? (
          <text
            x={lastWith.x + barW / 2}
            y={Math.max(10, lastWith.y - 4)}
            textAnchor="middle"
            className="fill-base-content/70"
            style={{ fontSize: 9, fontFamily: 'ui-monospace, monospace' }}
          >
            {lastWith.winrate}%
          </text>
        ) : null}
      </svg>
    </div>
  )
}
