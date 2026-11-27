import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { Clock3, X } from 'lucide-react'
import useSheetSwipeDismiss from '../../hooks/useSheetSwipeDismiss'
import PnlSparkline from './PnlSparkline'
import PositionManagePanel from './PositionManagePanel'

function fmt(n, digits = 2) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toFixed(digits)
}

function fmtPrice(n) {
  return fmt(n, 5)
}

function Section({ title, children }) {
  return (
    <div className="mb-4">
      <p className="mb-2 text-[11px] font-semibold tracking-wide text-base-content/45 uppercase">
        {title}
      </p>
      {children}
    </div>
  )
}

function Cell({ label, value, tone = '' }) {
  return (
    <div className="rounded-xl border border-base-300/70 bg-base-100/40 px-3 py-2.5">
      <p className="text-[10px] text-base-content/40">{label}</p>
      <p className={`mono mt-1 text-sm font-medium break-all ${tone}`}>{value}</p>
    </div>
  )
}

export default function PositionDetailSheet({
  position,
  series = [],
  currency = 'USD',
  onClose,
  quickDismiss = false,
}) {
  const swipe = useSheetSwipeDismiss(onClose, {
    threshold: quickDismiss ? 56 : 100,
    enabled: Boolean(position),
  })

  useEffect(() => {
    if (!position) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [position, onClose])

  if (!position) return null

  const profit = Number(position.profit || 0)
  const swap = Number(position.swap || 0)
  const net = profit + swap
  const win = profit >= 0
  const opened = position.time?.replace('T', ' ')?.slice(0, 19)
  const updated = position.time_update?.replace('T', ' ')?.slice(0, 19)

  return createPortal(
    <div className="fixed inset-0 z-[90]">
      <button
        type="button"
        className="absolute inset-0 bg-black/55"
        style={{ opacity: swipe.backdropOpacity }}
        aria-label="Fermer"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Détail position ${position.ticket}`}
        className="absolute inset-x-0 bottom-0 mx-auto max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-base-300 bg-base-100 shadow-2xl animate-rise"
        style={swipe.sheetStyle}
      >
        <div
          className="sticky top-0 z-10 cursor-grab border-b border-base-300/80 bg-base-100/95 px-4 py-3 backdrop-blur active:cursor-grabbing touch-none select-none"
          {...swipe.handleProps}
        >
          <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-base-300" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className={`badge ${position.type === 'BUY' ? 'badge-success' : 'badge-error'}`}>
                  {position.type}
                </span>
                <span className="font-semibold">{position.symbol}</span>
                {quickDismiss ? (
                  <span className="badge badge-ghost badge-xs text-base-content/45">swipe ↓</span>
                ) : null}
              </div>
              <p className="mono mt-1 text-xs text-base-content/45">Ticket #{position.ticket}</p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              onClick={onClose}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="mt-1 text-center text-[10px] text-base-content/35">
            Glisser vers le bas pour fermer
            {quickDismiss ? ' · seuil réduit' : ''}
          </p>
        </div>

        <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
          <div className="mb-4 rounded-2xl border border-base-300/70 bg-base-200/70 p-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] text-base-content/45">Profit flottant</p>
                <p className={`mono text-3xl font-semibold ${win ? 'text-success' : 'text-error'}`}>
                  {win ? '+' : ''}
                  {fmt(profit)}
                  <span className="ml-1 text-sm font-normal text-base-content/45">{currency}</span>
                </p>
                <p className="mono mt-1 text-xs text-base-content/50">
                  Swap {fmt(swap)} · Net {fmt(net)}
                </p>
              </div>
              <PnlSparkline points={series} width={120} height={40} />
            </div>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-base-content/45">
              <Clock3 className="size-3.5" />
              Ouverte {opened || '—'}
            </div>
          </div>

          <Section title="Prix">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="Entrée" value={fmtPrice(position.price_open)} />
              <Cell label="Courant" value={fmtPrice(position.price_current)} />
              <Cell label="Bid" value={fmtPrice(position.bid)} />
              <Cell label="Ask" value={fmtPrice(position.ask)} />
            </div>
          </Section>

          <Section title="Stops">
            <div className="grid grid-cols-2 gap-2">
              <Cell
                label="Stop Loss"
                value={position.sl ? fmtPrice(position.sl) : '—'}
                tone="text-error"
              />
              <Cell
                label="Take Profit"
                value={position.tp ? fmtPrice(position.tp) : '—'}
                tone="text-success"
              />
              <Cell
                label="Distance SL"
                value={position.sl_pips != null ? `${position.sl_pips} pips` : '—'}
              />
              <Cell
                label="Distance TP"
                value={position.tp_pips != null ? `${position.tp_pips} pips` : '—'}
              />
            </div>
          </Section>

          <Section title="Performance">
            <div className="grid grid-cols-2 gap-2">
              <Cell
                label="Pips"
                value={position.pips != null ? `${position.pips > 0 ? '+' : ''}${position.pips}` : '—'}
                tone={Number(position.pips) >= 0 ? 'text-success' : 'text-error'}
              />
              <Cell label="Volume" value={String(position.volume)} />
              <Cell
                label="Risque (SL)"
                value={position.risk_pips != null ? `${position.risk_pips} pips` : '—'}
              />
              <Cell
                label="Reward (TP)"
                value={position.reward_pips != null ? `${position.reward_pips} pips` : '—'}
              />
              <Cell
                label="R:R prévu"
                value={position.risk_reward != null ? `1 : ${position.risk_reward}` : '—'}
              />
              <Cell label="Devise" value={currency} />
            </div>
          </Section>

          <PositionManagePanel position={position} onClosed={onClose} />

          <Section title="Métadonnées MT5">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="Magic" value={String(position.magic ?? '—')} />
              <Cell label="Identifier" value={String(position.identifier || position.ticket)} />
              <Cell label="Reason" value={String(position.reason ?? '—')} />
              <Cell label="Commentaire" value={position.comment || '—'} />
              <Cell label="Ouverture" value={opened || '—'} />
              <Cell label="MAJ" value={updated || '—'} />
            </div>
          </Section>
        </div>
      </div>
    </div>,
    document.body,
  )
}
