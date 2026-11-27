/** Mini sparkline SVG à partir d’une série de PnL. */
export default function PnlSparkline({ points = [], width = 96, height = 28 }) {
  if (!points.length) {
    return (
      <svg width={width} height={height} className="opacity-30">
        <line x1="0" y1={height / 2} x2={width} y2={height / 2} stroke="currentColor" strokeWidth="1" />
      </svg>
    )
  }

  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const last = points[points.length - 1]
  const positive = last >= 0
  const color = positive ? '#5fbf8a' : '#e07a6c'

  const coords = points.map((v, i) => {
    const x = points.length === 1 ? width / 2 : (i / (points.length - 1)) * width
    const y = height - ((v - min) / span) * (height - 4) - 2
    return `${x},${y}`
  })

  const area = `0,${height} ${coords.join(' ')} ${width},${height}`

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <polyline
        fill={positive ? 'rgba(95,191,138,0.12)' : 'rgba(224,122,108,0.12)'}
        stroke="none"
        points={area}
      />
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={coords.join(' ')}
      />
    </svg>
  )
}
