import { useCallback, useRef, useState } from 'react'

/**
 * Swipe vers le bas sur la poignée / header pour fermer un bottom sheet.
 * @param {() => void} onClose
 * @param {{ threshold?: number, enabled?: boolean }} [opts]
 */
export default function useSheetSwipeDismiss(onClose, { threshold = 96, enabled = true } = {}) {
  const startY = useRef(0)
  const dragging = useRef(false)
  const offsetRef = useRef(0)
  const [offset, setOffset] = useState(0)
  const [draggingUi, setDraggingUi] = useState(false)

  const reset = useCallback(() => {
    dragging.current = false
    offsetRef.current = 0
    setDraggingUi(false)
    setOffset(0)
  }, [])

  const onPointerDown = useCallback(
    (e) => {
      if (!enabled || (e.button != null && e.button !== 0)) return
      dragging.current = true
      setDraggingUi(true)
      startY.current = e.clientY
      offsetRef.current = 0
      e.currentTarget.setPointerCapture?.(e.pointerId)
    },
    [enabled],
  )

  const onPointerMove = useCallback((e) => {
    if (!dragging.current) return
    const dy = Math.max(0, e.clientY - startY.current)
    offsetRef.current = dy
    setOffset(dy)
  }, [])

  const onPointerUp = useCallback(() => {
    if (!dragging.current) return
    const dy = offsetRef.current
    dragging.current = false
    setDraggingUi(false)
    if (dy >= threshold) {
      offsetRef.current = 0
      setOffset(0)
      onClose?.()
      return
    }
    offsetRef.current = 0
    setOffset(0)
  }, [onClose, threshold])

  const onPointerCancel = useCallback(() => {
    reset()
  }, [reset])

  const sheetStyle =
    offset > 0
      ? {
          transform: `translateY(${offset}px)`,
          transition: draggingUi ? 'none' : 'transform 180ms ease-out',
        }
      : draggingUi
        ? { transition: 'none' }
        : undefined

  const backdropOpacity = Math.max(0.2, 0.55 - offset / 400)

  return {
    offset,
    dragging: draggingUi,
    sheetStyle,
    backdropOpacity,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      style: { touchAction: 'none' },
    },
  }
}
