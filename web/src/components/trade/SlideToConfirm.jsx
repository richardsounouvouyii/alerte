import { useRef, useState } from 'react'
import { ChevronRight, Lock } from 'lucide-react'

/**
 * Double confirm type slide.
 * enabled=false → UI visible mais verrouillée (Live bientôt).
 */
export default function SlideToConfirm({
  label = 'Glisser pour confirmer',
  lockedLabel = 'Live verrouillé',
  enabled = true,
  onConfirm,
  tone = 'primary',
}) {
  const trackRef = useRef(null)
  const draggingRef = useRef(false)
  const maxRef = useRef(0)
  const xRef = useRef(0)
  const [x, setX] = useState(0)

  const setPos = (v) => {
    xRef.current = v
    setX(v)
  }

  const onDown = (e) => {
    if (!enabled) return
    const track = trackRef.current
    if (!track) return
    track.setPointerCapture?.(e.pointerId)
    draggingRef.current = true
    maxRef.current = Math.max(0, track.clientWidth - 48)
    const rect = track.getBoundingClientRect()
    setPos(Math.min(maxRef.current, Math.max(0, e.clientX - rect.left - 24)))
  }

  const onMove = (e) => {
    if (!enabled || !draggingRef.current) return
    const track = trackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    setPos(Math.min(maxRef.current, Math.max(0, e.clientX - rect.left - 24)))
  }

  const onUp = () => {
    if (!enabled || !draggingRef.current) return
    draggingRef.current = false
    const done = xRef.current >= maxRef.current * 0.9
    if (done) onConfirm?.()
    setPos(0)
  }

  return (
    <div
      ref={trackRef}
      className={`relative h-12 select-none overflow-hidden rounded-full border touch-none ${
        enabled
          ? tone === 'danger'
            ? 'border-error/40 bg-error/10'
            : 'border-primary/40 bg-primary/10'
          : 'border-base-300/60 bg-base-100/40 opacity-70'
      }`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <p className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1 text-xs text-base-content/55">
        {!enabled ? <Lock className="size-3.5" /> : null}
        {enabled ? label : lockedLabel}
      </p>
      <div
        className={`absolute top-1 left-1 flex size-10 items-center justify-center rounded-full shadow ${
          enabled
            ? tone === 'danger'
              ? 'bg-error text-error-content'
              : 'bg-primary text-primary-content'
            : 'bg-base-300 text-base-content/50'
        }`}
        style={{ transform: `translateX(${x}px)` }}
      >
        <ChevronRight className="size-5" />
      </div>
    </div>
  )
}
