import { useMemo } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Label,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

export default function MarketChartCanvas({
  data,
  stroke,
  fillId,
  axis,
  grid,
  tipBg,
  tipBorder,
  livePrice,
  onHover,
  animate = true,
}) {
  const domain = useMemo(() => {
    if (!data.length) return ['auto', 'auto']
    const lows = data.map((d) => d.low ?? d.close)
    const highs = data.map((d) => d.high ?? d.close)
    let min = Math.min(...lows)
    let max = Math.max(...highs)
    if (livePrice != null) {
      min = Math.min(min, livePrice)
      max = Math.max(max, livePrice)
    }
    const pad = (max - min) * 0.06 || 0.00015
    return [Number((min - pad).toFixed(5)), Number((max + pad).toFixed(5))]
  }, [data, livePrice])

  const markers = useMemo(
    () => data.filter((d) => d.marker === 'BUY' || d.marker === 'SELL'),
    [data],
  )

  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={data}
        margin={{ top: 16, right: 10, left: 4, bottom: 4 }}
        onMouseMove={(state) => {
          const payload = state?.activePayload?.[0]?.payload
          onHover?.(payload || null)
        }}
        onMouseLeave={() => onHover?.(null)}
      >
        <defs>
          <linearGradient id="fillUp" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#5fbf8a" stopOpacity={0.4} />
            <stop offset="100%" stopColor="#5fbf8a" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="fillDown" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e07a6c" stopOpacity={0.4} />
            <stop offset="100%" stopColor="#e07a6c" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={grid} vertical={false} strokeDasharray="3 6" />
        <XAxis
          dataKey="label"
          tick={{ fill: axis, fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          minTickGap={36}
          dy={4}
        />
        <YAxis
          domain={domain}
          orientation="right"
          width={54}
          tick={{ fill: axis, fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v) => Number(v).toFixed(4)}
          dx={2}
        />
        <Tooltip
          cursor={{ stroke: axis, strokeOpacity: 0.25, strokeDasharray: '4 4' }}
          contentStyle={{
            background: tipBg,
            border: `1px solid ${tipBorder}`,
            borderRadius: 12,
            fontSize: 12,
            boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
          }}
          labelStyle={{ color: axis }}
          formatter={(value, _name, item) => {
            const marker = item?.payload?.marker
            if (marker) return [`${Number(value).toFixed(5)} · ${marker}`, 'Close']
            return [Number(value).toFixed(5), 'Close']
          }}
        />
        <Area
          type="monotone"
          dataKey="close"
          stroke={stroke}
          strokeWidth={2.5}
          fill={`url(#${fillId})`}
          dot={false}
          activeDot={{ r: 5, strokeWidth: 0, fill: stroke }}
          isAnimationActive={animate}
          animationDuration={450}
        />
        {livePrice != null ? (
          <ReferenceLine
            y={livePrice}
            stroke="#7dcea0"
            strokeDasharray="5 5"
            strokeWidth={1.5}
            ifOverflow="extendDomain"
          >
            <Label
              value={`live ${Number(livePrice).toFixed(5)}`}
              position="insideTopRight"
              fill="#7dcea0"
              fontSize={10}
              offset={6}
            />
          </ReferenceLine>
        ) : null}
        {markers.map((m) => (
          <ReferenceDot
            key={`${m.markerId || m.time}-${m.marker}`}
            x={m.label}
            y={m.close}
            r={6}
            fill={m.marker === 'BUY' ? '#5fbf8a' : '#e07a6c'}
            stroke="#0e1412"
            strokeWidth={2}
            ifOverflow="extendDomain"
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  )
}
