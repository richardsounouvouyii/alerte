import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { Clock3, X } from 'lucide-react'
import useSheetSwipeDismiss from '../../hooks/useSheetSwipeDismiss'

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

export default function DealDetailSheet({ deal, currency = 'USD', onClose }) {
  const swipe = useSheetSwipeDismiss(onClose, {
    threshold: 88,
    enabled: Boolean(deal),
  })

  useEffect(() => {
    if (!deal) return undefined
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
  }, [deal, onClose])

  if (!deal) return null

  const profit = Number(deal.profit || 0)
  const swap = Number(deal.swap || 0)
  const commission = Number(deal.commission || 0)
  const fee = Number(deal.fee || 0)
  const net = profit + swap + commission + fee
  const win = profit >= 0
  const when = deal.time?.replace('T', ' ')?.slice(0, 19)
  const side = deal.type_label || (deal.type === 0 ? 'BUY' : deal.type === 1 ? 'SELL' : String(deal.type))
  const entry = deal.entry_label || String(deal.entry ?? '—')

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
        aria-label={`Détail deal ${deal.ticket}`}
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
                <span
                  className={`badge ${
                    side === 'BUY' ? 'badge-success' : side === 'SELL' ? 'badge-error' : 'badge-ghost'
                  }`}
                >
                  {side}
                </span>
                <span className="badge badge-outline badge-sm">{entry}</span>
                <span className="font-semibold">{deal.symbol || 'EURUSDm'}</span>
              </div>
              <p className="mono mt-1 text-xs text-base-content/45">Deal #{deal.ticket}</p>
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
          </p>
        </div>

        <div className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
          <div className="mb-4 rounded-2xl border border-base-300/70 bg-base-200/70 p-4">
            <p className="text-[10px] text-base-content/45">Résultat</p>
            <p className={`mono text-3xl font-semibold ${win ? 'text-success' : 'text-error'}`}>
              {win ? '+' : ''}
              {fmt(profit)}
              <span className="ml-1 text-sm font-normal text-base-content/45">{currency}</span>
            </p>
            <p className="mono mt-1 text-xs text-base-content/50">
              Net {fmt(net)} · Swap {fmt(swap)} · Comm. {fmt(commission)}
            </p>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-base-content/45">
              <Clock3 className="size-3.5" />
              {when || '—'}
            </div>
          </div>

          <Section title="Exécution">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="Prix" value={fmtPrice(deal.price)} />
              <Cell label="Volume" value={String(deal.volume ?? '—')} />
              <Cell label="Sens" value={side} />
              <Cell label="Entrée / Sortie" value={entry} />
            </div>
          </Section>

          <Section title="Frais">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="Profit" value={fmt(profit)} tone={win ? 'text-success' : 'text-error'} />
              <Cell label="Swap" value={fmt(swap)} />
              <Cell label="Commission" value={fmt(commission)} />
              <Cell label="Fee" value={fmt(fee)} />
              <Cell label="Net" value={fmt(net)} tone={net >= 0 ? 'text-success' : 'text-error'} />
              <Cell label="Devise" value={currency} />
            </div>
          </Section>

          <Section title="Liens MT5">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="Order" value={String(deal.order ?? '—')} />
              <Cell label="Position ID" value={String(deal.position_id || '—')} />
              <Cell label="Magic" value={String(deal.magic ?? '—')} />
              <Cell label="Reason" value={String(deal.reason ?? '—')} />
              <Cell label="Commentaire" value={deal.comment || '—'} />
              <Cell label="Ticket deal" value={String(deal.ticket)} />
            </div>
          </Section>
        </div>
      </div>
    </div>,
    document.body,
  )
}
