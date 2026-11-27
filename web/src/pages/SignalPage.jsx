import { ArrowDownRight, ArrowUpRight, LoaderCircle, RefreshCw } from 'lucide-react'
import ListCard from '../components/ui/ListCard'
import ContextStrip from '../components/signal/ContextStrip'
import MarketChart from '../components/signal/MarketChart'
import PlanCard from '../components/signal/PlanCard'
import SignalFeed from '../components/signal/SignalFeed'
import SignalHero from '../components/signal/SignalHero'
import SkeletonSignal from '../components/signal/SkeletonSignal'
import TimeframesGrid from '../components/signal/TimeframesGrid'
import { useMarket } from '../context/MarketContext'
import usePullToRefresh from '../hooks/usePullToRefresh'

export default function SignalPage() {
  const {
    analysis,
    loading,
    runAnalysis,
    positions,
    journal,
    openCount,
    floatPnl,
    candles,
    candlesLoading,
    chartTf,
    changeChartTf,
  } = useMarket()

  const { pull, refreshing, ready } = usePullToRefresh(runAnalysis, {
    disabled: loading,
  })

  const showSkeleton = (loading || refreshing) && !analysis
  const busy = loading || refreshing

  return (
    <section className="animate-rise relative space-y-3 pb-6">
      <div
        className="pointer-events-none flex items-center justify-center overflow-hidden transition-[height,opacity] duration-150"
        style={{
          height: pull > 0 || refreshing ? Math.max(pull, refreshing ? 44 : 0) : 0,
          opacity: pull > 8 || refreshing ? 1 : 0,
        }}
      >
        <div className="flex items-center gap-2 text-xs text-primary">
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <RefreshCw
              className="size-4 transition-transform"
              style={{ transform: `rotate(${Math.min(pull, 100) * 2}deg)` }}
            />
          )}
          {busy ? 'Analyse…' : ready ? 'Relâche pour analyser' : 'Tire pour actualiser'}
        </div>
      </div>

      {showSkeleton ? (
        <SkeletonSignal />
      ) : (
        <SignalHero
          analysis={analysis}
          loading={busy}
          onAnalyze={runAnalysis}
          bid={positions?.bid}
          ask={positions?.ask}
          recentScores={journal?.recent}
        />
      )}

      {/* Graphique pleine largeur — juste sous le verdict */}
      <MarketChart
        candlesData={candles}
        loading={candlesLoading}
        tf={chartTf}
        onTfChange={changeChartTf}
        journalRecent={journal?.recent}
        livePrice={positions?.bid ?? null}
      />

      {busy && analysis ? (
        <SkeletonSignal />
      ) : analysis ? (
        <>
          <PlanCard plan={analysis.plan_trade} />
          <TimeframesGrid timeframes={analysis.timeframes} />

          <div className="grid gap-3 sm:grid-cols-2">
            <ListCard
              title="Baissier"
              icon={<ArrowDownRight className="size-4 text-error" />}
              items={analysis.points_baissiers}
              tone="error"
            />
            <ListCard
              title="Haussier"
              icon={<ArrowUpRight className="size-4 text-success" />}
              items={analysis.points_haussiers}
              tone="success"
            />
          </div>

          <ContextStrip analysis={analysis} />
        </>
      ) : null}

      <SignalFeed
        journal={journal}
        positions={positions}
        openCount={openCount}
        floatPnl={floatPnl}
      />
    </section>
  )
}
