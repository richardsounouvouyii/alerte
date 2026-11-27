import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Beaker, Clock3, X } from 'lucide-react'
import useSheetSwipeDismiss from '../../hooks/useSheetSwipeDismiss'
import { badgeClass } from '../../lib/signal'
import { confidenceLabel } from '../../lib/tradeMath'

function fmtPrice(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toFixed(5)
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

function outcomeMeta(outcome) {
  switch (outcome) {
    case 'TP_HIT':
      return { label: 'TP touché — aurait gagné', tone: 'text-success' }
    case 'SL_HIT':
      return { label: 'SL touché — aurait perdu', tone: 'text-error' }
    case 'EXPIRED':
      return { label: 'Expiré sans TP/SL clair', tone: 'text-base-content/55' }
    default:
      return { label: 'En attente de jugement paper', tone: 'text-warning' }
  }
}

export default function JournalDetailSheet({ row, onClose }) {
  const swipe = useSheetSwipeDismiss(onClose, {
    threshold: 88,
    enabled: Boolean(row),
  })

  useEffect(() => {
    if (!row) return undefined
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
  }, [row, onClose])

  if (!row) return null

  const score = Number(row.score)
  const scoreLabel = Number.isFinite(score) ? (score > 0 ? `+${score}` : String(score)) : '—'
  const conf = confidenceLabel(score)
  const outcome = row.outcome || 'PENDING'
  const om = outcomeMeta(outcome)
  const confident =
    (row.signal === 'BUY' || row.signal === 'SELL') && Math.abs(score || 0) >= 11
  const when = row.timestamp_utc?.replace('T', ' ')?.slice(0, 19)
  const checked = row.outcome_checked_at?.replace('T', ' ')?.slice(0, 19)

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
        aria-label={`Détail analyse ${row.id}`}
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
              <div className="flex flex-wrap items-center gap-2">
                <span className={`badge ${badgeClass(row.signal)}`}>
                  {row.signal === 'WAIT' ? 'Attendre' : row.signal}
                </span>
                <span className="font-semibold">{row.symbole || 'EURUSDm'}</span>
              </div>
              <p className="mono mt-1 text-xs text-base-content/45">Analyse #{row.id}</p>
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
            <p className="text-[10px] text-base-content/45">Score</p>
            <p className="mono text-3xl font-semibold">{scoreLabel}</p>
            <p className={`mt-1 text-xs ${conf.tone}`}>Confiance {conf.label}</p>
            <p className={`mt-2 text-sm font-medium ${om.tone}`}>{om.label}</p>
            <div className="mt-3 flex items-center gap-2 text-[11px] text-base-content/45">
              <Clock3 className="size-3.5" />
              {when || '—'}
            </div>
          </div>

          <Section title="Niveaux">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="Entrée" value={fmtPrice(row.prix)} />
              <Cell label="Session" value={row.session || '—'} />
              <Cell label="Stop Loss" value={fmtPrice(row.stop_loss)} tone="text-error" />
              <Cell label="Take Profit" value={fmtPrice(row.take_profit)} tone="text-success" />
            </div>
          </Section>

          <Section title="Contexte">
            <div className="grid grid-cols-2 gap-2">
              <Cell label="BOS" value={row.bos_event || '—'} />
              <Cell label="Volume" value={row.volume_state || '—'} />
              <Cell label="Dry run" value={row.dry_run ? 'Oui' : 'Non'} />
              <Cell label="Jugé le" value={checked || '—'} />
              <Cell label="Notes" value={row.notes || '—'} />
              <Cell label="Outcome" value={outcome} />
            </div>
          </Section>

          {confident ? (
            <Link
              to="/labo"
              onClick={onClose}
              className="btn btn-primary mb-3 w-full gap-2"
            >
              <Beaker className="size-4" />
              Voir suggestion live (Labo)
              <ArrowRight className="size-4" />
            </Link>
          ) : null}

          <p className="text-center text-[11px] text-base-content/40">
            Lecture paper — pas un ordre réel
          </p>
        </div>
      </div>
    </div>,
    document.body,
  )
}
