import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { X } from 'lucide-react'
import useSheetSwipeDismiss from '../../hooks/useSheetSwipeDismiss'

const TIPS = [
  {
    title: 'Scan auto',
    body: 'Toutes les ~3 min. Tap sur « scan m:ss » dans la TopBar pour relancer.',
  },
  {
    title: 'Simulation vs Live',
    body: 'Par défaut tout est dry-run. L’ordre réel exige mdp Live + case + slide.',
  },
  {
    title: 'Labo & Bilan',
    body: 'Labo = suggestion live. Bilan = ce que tu as évité / jugé paper. Appui long Bilan → À juger.',
  },
  {
    title: 'Positions',
    body: 'Ouvre une fiche pour modifier SL/TP ou fermer (simu puis Live). Swipe ↓ pour fermer le sheet.',
  },
  {
    title: 'Gestion auto SL/TP',
    body: 'Sur Positions : BE +10 p, trailing, adverse, TP+, et partial 50% TP (ferme la moitié, laisse courir le reste). Simu par défaut ; Live via slide ou Auto Live (Compte).',
  },
  {
    title: 'Alertes TP/SL',
    body: 'Son + toast dès qu’une position ouverte approche TP ou SL (~28 % restant).',
  },
]

export default function HelpSheet({ open, onClose }) {
  const swipe = useSheetSwipeDismiss(onClose, { threshold: 80, enabled: open })

  useEffect(() => {
    if (!open) return undefined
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
  }, [open, onClose])

  if (!open) return null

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
        aria-label="Aide Alerte"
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
              <p className="text-lg font-bold">Aide</p>
              <p className="text-xs text-base-content/50">Raccourcis utiles</p>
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
        </div>

        <div className="space-y-3 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4">
          {TIPS.map((t) => (
            <div
              key={t.title}
              className="rounded-2xl border border-base-300/60 bg-base-200/40 px-3 py-2.5"
            >
              <p className="text-sm font-semibold">{t.title}</p>
              <p className="mt-1 text-xs leading-relaxed text-base-content/60">{t.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
