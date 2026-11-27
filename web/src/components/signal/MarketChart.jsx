import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { CandlestickChart, Expand, Minimize2, RotateCcw, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useTheme } from '../../context/ThemeContext'
import useChartViewport from '../../hooks/useChartViewport'
import { attachSignalMarkers } from '../../lib/chartMarkers'

const MarketChartCanvas = lazy(() => import('./MarketChartCanvas'))

const TF_OPTIONS = ['M5', 'M15', 'H1']

function ChartBody({
  data,
  loading,
  stroke,
  fillId,
  axis,
  grid,
  tipBg,
  tipBorder,
  livePrice,
  onHover,
  setNode,
  animate,
  tall,
}) {
  return (
    <div className="w-full">
      <div
        ref={setNode}
        className={`relative w-full touch-none select-none ${
          tall ? 'h-[min(72dvh,680px)] min-h-[340px]' : 'h-[min(44vh,360px)] min-h-[240px]'
        }`}
      >
        {loading && !data.length ? (
          <div className="flex h-full items-center justify-center">
            <span className="loading loading-spinner loading-md text-primary" />
          </div>
        ) : !data.length ? (
          <div className="flex h-full items-center justify-center text-sm text-base-content/45">
            Graphique indisponible
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            }
          >
            <MarketChartCanvas
              data={data}
              stroke={stroke}
              fillId={fillId}
              axis={axis}
              grid={grid}
              tipBg={tipBg}
              tipBorder={tipBorder}
              livePrice={livePrice}
              onHover={onHover}
              animate={animate}
            />
          </Suspense>
        )}
      </div>
      <p className="px-4 pb-3 text-center text-[10px] text-base-content/40">
        Tap plein écran · swipe · pinch · double-tap reset
      </p>
    </div>
  )
}

function ChartHeader({
  symbol,
  price,
  delta,
  up,
  tf,
  onTfChange,
  markerCount,
  zoomed,
  onReset,
  onExpand,
  onClose,
  fullscreen,
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-2">
      <div className="min-w-0">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium tracking-wide text-base-content/50 uppercase">
          <CandlestickChart className="size-3.5 text-primary" />
          Évolution
          <span className="normal-case text-base-content/35">· {symbol}</span>
        </div>
        <p className="mono text-3xl font-semibold tracking-tight leading-none">
          {price != null ? Number(price).toFixed(5) : '—'}
        </p>
        <p className={`mono mt-1.5 text-xs ${up ? 'text-success' : 'text-error'}`}>
          {delta != null ? `${up ? '+' : ''}${delta.toFixed(5)}` : '—'}
          <span className="text-base-content/40"> · {tf}</span>
          {markerCount > 0 ? (
            <span className="text-base-content/40"> · {markerCount} sig.</span>
          ) : null}
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-2">
        <div className="flex items-center gap-1">
          {zoomed ? (
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              onClick={onReset}
              aria-label="Reset zoom"
            >
              <RotateCcw className="size-3.5" />
            </button>
          ) : null}
          {fullscreen ? (
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              onClick={onClose}
              aria-label="Fermer"
            >
              <X className="size-4" />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              onClick={onExpand}
              aria-label="Plein écran"
            >
              <Expand className="size-3.5" />
            </button>
          )}
        </div>
        <div className="flex rounded-xl border border-base-300 bg-base-100/50 p-0.5">
          {TF_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                tf === option
                  ? 'bg-primary text-primary-content'
                  : 'text-base-content/50 hover:text-base-content'
              }`}
              onClick={() => onTfChange?.(option)}
            >
              {option}
            </button>
          ))}
        </div>
        <div className="flex gap-3 text-[10px] text-base-content/45">
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-success" /> BUY
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-error" /> SELL
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-px w-3 border-t border-dashed border-primary" /> LIVE
          </span>
        </div>
      </div>
    </div>
  )
}

export default function MarketChart({
  candlesData,
  loading,
  tf,
  onTfChange,
  journalRecent = [],
  livePrice = null,
}) {
  const { isDark } = useTheme()
  const candles = candlesData?.candles || []
  const [hover, setHover] = useState(null)
  const [fullscreen, setFullscreen] = useState(false)
  const axis = isDark ? 'rgba(230,239,233,0.5)' : 'rgba(21,32,25,0.5)'
  const grid = isDark ? 'rgba(230,239,233,0.1)' : 'rgba(21,32,25,0.1)'
  const tipBg = isDark ? '#151c19' : '#e7eee9'
  const tipBorder = isDark ? '#222c27' : '#d5dfd8'

  const fullData = useMemo(
    () => attachSignalMarkers(candles, journalRecent, tf),
    [candles, journalRecent, tf],
  )

  const openFs = () => setFullscreen(true)
  const { start, size, reset, setNode, zoomed } = useChartViewport(fullData.length, {
    onTap: () => {
      if (!fullscreen) openFs()
    },
  })

  const data = useMemo(
    () => fullData.slice(start, start + size),
    [fullData, start, size],
  )

  const last = data[data.length - 1]
  const first = data[0]
  const delta = last && first ? last.close - first.close : null
  const up = (delta ?? 0) >= 0
  const stroke = up ? '#5fbf8a' : '#e07a6c'
  const fillId = up ? 'fillUp' : 'fillDown'
  const markerCount = data.filter((d) => d.marker).length
  const price = hover?.price ?? livePrice ?? last?.close
  const symbol = candlesData?.symbol || 'EURUSDm'

  useEffect(() => {
    if (!fullscreen) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape') setFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [fullscreen])

  useEffect(() => {
    reset()
  }, [tf]) // eslint-disable-line react-hooks/exhaustive-deps

  const headerProps = {
    symbol,
    price,
    delta,
    up,
    tf,
    onTfChange,
    markerCount,
    zoomed,
    onReset: reset,
    onExpand: openFs,
    onClose: () => setFullscreen(false),
  }

  const bodyProps = {
    data,
    loading,
    stroke,
    fillId,
    axis,
    grid,
    tipBg,
    tipBorder,
    livePrice,
    onHover: setHover,
    setNode,
    animate: !zoomed,
  }

  return (
    <>
      <section className="relative -mx-4 overflow-hidden border-y border-base-300/70 bg-base-200/90">
        <ChartHeader {...headerProps} fullscreen={false} />
        {!fullscreen ? <ChartBody {...bodyProps} tall={false} /> : (
          <div className="flex h-[min(48vh,380px)] min-h-[260px] items-center justify-center text-xs text-base-content/40">
            Ouvert en plein écran…
          </div>
        )}
      </section>

      {fullscreen
        ? createPortal(
            <div className="fixed inset-0 z-[80] flex flex-col bg-base-100">
              <div className="flex items-center justify-between border-b border-base-300 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Minimize2 className="size-4 text-primary" />
                  Graphique plein écran
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setFullscreen(false)}
                >
                  Fermer
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <ChartHeader {...headerProps} fullscreen />
                <ChartBody {...bodyProps} tall />
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
