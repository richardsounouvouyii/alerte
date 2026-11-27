import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { Activity, BookOpen, CandlestickChart, ChevronRight, Inbox } from 'lucide-react'
import DealDetailSheet from '../components/positions/DealDetailSheet'
import PositionCard from '../components/positions/PositionCard'
import PositionDetailSheet from '../components/positions/PositionDetailSheet'
import PositionManagerPanel from '../components/positions/PositionManagerPanel'
import PageSkeleton from '../components/ui/PageSkeleton'
import Panel from '../components/ui/Panel'
import usePnlSeries from '../hooks/usePnlSeries'
import usePositionManager from '../hooks/usePositionManager'
import { useMarket } from '../context/MarketContext'

const FILTERS = ['ALL', 'BUY', 'SELL']

export default function PositionsPage() {
  const { positions, history, openCount, floatPnl, account } = useMarket()
  const list = positions?.positions || []
  const seriesMap = usePnlSeries(list)
  const manager = usePositionManager()
  const manageByTicket = useMemo(() => {
    const map = {}
    for (const a of manager.proposed || []) {
      map[String(a.ticket)] = a
    }
    return map
  }, [manager.proposed])
  const [filter, setFilter] = useState('ALL')
  const [selected, setSelected] = useState(null)
  const [selectedDeal, setSelectedDeal] = useState(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const openedFromLive = useRef(false)
  const [quickDismiss, setQuickDismiss] = useState(false)
  const currency = account?.currency || 'USD'

  // garder le détail synchro avec le polling
  const selectedLive = useMemo(() => {
    if (!selected) return null
    return list.find((p) => p.ticket === selected.ticket) || selected
  }, [list, selected])

  // Après ordre Live : ouvrir le détail (?ticket=… ou nouvelle position)
  useEffect(() => {
    const ticketParam = searchParams.get('ticket')
    const fromLive = searchParams.get('fromLive') === '1'
    if (!ticketParam && !fromLive) {
      openedFromLive.current = false
      return
    }
    if (openedFromLive.current && selected) return

    let target = null
    if (ticketParam) {
      target = list.find((p) => String(p.ticket) === String(ticketParam)) || null
    }
    if (!target && fromLive) {
      const prev = location.state?.prevTickets
      if (Array.isArray(prev)) {
        const prevSet = new Set(prev.map(String))
        target = list.find((p) => !prevSet.has(String(p.ticket))) || null
      }
      if (!target && list.length > 0) {
        target = [...list].sort((a, b) => Number(b.ticket) - Number(a.ticket))[0]
      }
    }

    if (target) {
      setSelected(target)
      openedFromLive.current = true
      if (fromLive || ticketParam) setQuickDismiss(true)
      if (ticketParam || fromLive) {
        const next = new URLSearchParams(searchParams)
        next.delete('ticket')
        next.delete('fromLive')
        setSearchParams(next, { replace: true })
      }
    }
  }, [list, searchParams, setSearchParams, location.state, selected])

  const closeDetail = () => {
    setSelected(null)
    setQuickDismiss(false)
    openedFromLive.current = false
  }

  const filtered = useMemo(() => {
    if (filter === 'ALL') return list
    return list.filter((p) => p.type === filter)
  }, [list, filter])

  const deals = history?.deals || []
  const buys = list.filter((p) => p.type === 'BUY').length
  const sells = list.filter((p) => p.type === 'SELL').length
  const bootLoading = positions == null

  if (bootLoading) {
    return (
      <section className="animate-rise pb-6">
        <PageSkeleton cards={3} />
      </section>
    )
  }

  return (
    <section className="animate-rise space-y-3 pb-6">
      {/* Hero résumé */}
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs tracking-wide text-base-content/45 uppercase">Positions</p>
            <p className="mt-1 text-2xl font-bold tracking-tight">
              {openCount} ouverte{openCount > 1 ? 's' : ''}
            </p>
            <p className="mt-1 text-xs text-base-content/45">
              {buys} BUY · {sells} SELL · {positions?.symbol || 'EURUSDm'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-base-content/40">PnL flottant</p>
            <p
              className={`mono text-2xl font-semibold leading-none ${
                floatPnl >= 0 ? 'text-success' : 'text-error'
              }`}
            >
              {floatPnl >= 0 ? '+' : ''}
              {floatPnl.toFixed(2)}
            </p>
            <p className="mt-1 text-[10px] text-base-content/40">{currency}</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Mini
            icon={<CandlestickChart className="size-3.5" />}
            label="Bid"
            value={positions?.bid ? positions.bid.toFixed(5) : '—'}
          />
          <Mini
            icon={<Activity className="size-3.5" />}
            label="Ask"
            value={positions?.ask ? positions.ask.toFixed(5) : '—'}
          />
          <Mini
            icon={<BookOpen className="size-3.5" />}
            label="Deals"
            value={String(deals.length)}
          />
        </div>
      </div>

      {openCount > 0 ? <PositionManagerPanel manager={manager} /> : null}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={`btn btn-xs ${filter === f ? 'btn-primary' : 'btn-ghost border border-base-300'}`}
            onClick={() => setFilter(f)}
          >
            {f === 'ALL' ? 'Tous' : f}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-base-300 px-4 py-10 text-center">
          <Inbox className="mx-auto mb-2 size-8 text-base-content/30" />
          <p className="text-sm text-base-content/55">
            {openCount === 0
              ? 'Aucune position ouverte — tape un deal ci-dessous pour le détail'
              : `Aucune position ${filter}`}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => (
            <PositionCard
              key={p.ticket}
              position={p}
              series={seriesMap[String(p.ticket)] || [Number(p.profit || 0)]}
              currency={currency}
              manageHint={manageByTicket[String(p.ticket)] || null}
              onOpen={(p) => {
                setQuickDismiss(false)
                setSelected(p)
              }}
            />
          ))}
        </div>
      )}

      <PositionDetailSheet
        position={selectedLive}
        series={
          selectedLive
            ? seriesMap[String(selectedLive.ticket)] || [Number(selectedLive.profit || 0)]
            : []
        }
        currency={currency}
        quickDismiss={quickDismiss}
        onClose={closeDetail}
      />

      <DealDetailSheet
        deal={selectedDeal}
        currency={currency}
        onClose={() => setSelectedDeal(null)}
      />

      <Panel title="Derniers deals" icon={<BookOpen className="size-4 text-primary" />}>
        {deals.length === 0 ? (
          <p className="text-sm text-base-content/55">Aucun deal récent</p>
        ) : (
          <div className="space-y-2">
            {deals.slice(0, 12).map((d) => {
              const profit = Number(d.profit)
              return (
                <button
                  key={`${d.ticket}-${d.time}`}
                  type="button"
                  onClick={() => setSelectedDeal(d)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-base-300/50 bg-base-100/30 px-3 py-2.5 text-left transition hover:border-primary/40 hover:bg-base-100/60 active:scale-[0.99]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs text-base-content/70">{d.comment || 'deal'}</p>
                    <p className="mono text-[10px] text-base-content/40">
                      {d.time?.slice(0, 16)?.replace('T', ' ')} · #{d.ticket}
                      {d.type_label ? ` · ${d.type_label}` : ''}
                      {d.entry_label ? ` ${d.entry_label}` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`mono text-sm font-medium ${
                        profit >= 0 ? 'text-success' : 'text-error'
                      }`}
                    >
                      {profit >= 0 ? '+' : ''}
                      {profit.toFixed(2)}
                    </span>
                    <ChevronRight className="size-4 text-base-content/35" />
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </Panel>
    </section>
  )
}

function Mini({ icon, label, value }) {
  return (
    <div className="rounded-xl border border-base-300/70 bg-base-100/40 px-2.5 py-2">
      <div className="mb-0.5 flex items-center gap-1 text-[10px] text-base-content/45">
        {icon}
        {label}
      </div>
      <p className="mono text-xs font-medium">{value}</p>
    </div>
  )
}
