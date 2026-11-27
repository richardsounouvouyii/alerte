import { useCallback, useEffect, useRef, useState } from 'react'

const MIN_POINTS = 12

function dist(a, b) {
  const dx = a.clientX - b.clientX
  const dy = a.clientY - b.clientY
  return Math.hypot(dx, dy)
}

/**
 * Fenêtre visible sur une série (pan swipe + pinch zoom).
 * Attache les listeners non-passifs sur un élément via `ref`.
 */
export default function useChartViewport(length, { onTap } = {}) {
  const [start, setStart] = useState(0)
  const [size, setSize] = useState(length || MIN_POINTS)
  const gesture = useRef(null)
  const lastTap = useRef(0)
  const nodeRef = useRef(null)
  const lengthRef = useRef(length)
  const startRef = useRef(start)
  const sizeRef = useRef(size)
  const onTapRef = useRef(onTap)

  lengthRef.current = length
  startRef.current = start
  sizeRef.current = size
  onTapRef.current = onTap

  useEffect(() => {
    if (!length) return
    setSize((s) => Math.min(Math.max(s, MIN_POINTS), length))
    setStart((st) => Math.min(st, Math.max(0, length - MIN_POINTS)))
  }, [length])

  useEffect(() => {
    if (!length) return
    setStart((st) => {
      const s = Math.min(size, length)
      const atEnd = st + s >= length - 2
      return atEnd ? Math.max(0, length - s) : Math.min(st, Math.max(0, length - s))
    })
  }, [length, size])

  const clamp = useCallback((nextStart, nextSize, len) => {
    const s = Math.min(Math.max(nextSize, MIN_POINTS), Math.max(len, MIN_POINTS))
    const maxStart = Math.max(0, len - s)
    return {
      start: Math.min(Math.max(0, nextStart), maxStart),
      size: s,
    }
  }, [])

  const reset = useCallback(() => {
    const len = lengthRef.current || MIN_POINTS
    setStart(0)
    setSize(len)
  }, [])

  const setNode = useCallback(
    (node) => {
      if (nodeRef.current) {
        const prev = nodeRef.current
        prev.removeEventListener('touchstart', prev._alerteTouchStart)
        prev.removeEventListener('touchmove', prev._alerteTouchMove)
        prev.removeEventListener('touchend', prev._alerteTouchEnd)
        prev.removeEventListener('touchcancel', prev._alerteTouchEnd)
      }

      nodeRef.current = node
      if (!node) return

      const onTouchStart = (e) => {
        const len = lengthRef.current
        if (!len) return
        const touches = e.touches
        if (touches.length === 1) {
          const now = Date.now()
          if (now - lastTap.current < 280) {
            reset()
            lastTap.current = 0
            gesture.current = null
            return
          }
          lastTap.current = now
          gesture.current = {
            type: 'pan',
            x: touches[0].clientX,
            y: touches[0].clientY,
            start: startRef.current,
            size: sizeRef.current,
            moved: false,
          }
        } else if (touches.length === 2) {
          gesture.current = {
            type: 'pinch',
            distance: dist(touches[0], touches[1]),
            start: startRef.current,
            size: sizeRef.current,
          }
        }
      }

      const onTouchMove = (e) => {
        const g = gesture.current
        const len = lengthRef.current
        if (!g || !len) return
        const touches = e.touches

        if (g.type === 'pan' && touches.length === 1) {
          const dx = touches[0].clientX - g.x
          const dy = touches[0].clientY - g.y
          if (!g.moved && Math.hypot(dx, dy) < 8) return
          g.moved = true
          e.preventDefault()
          const pointsPerPx = g.size / Math.max(window.innerWidth, 1)
          const shifted = Math.round(-dx * pointsPerPx)
          const next = clamp(g.start + shifted, g.size, len)
          setStart(next.start)
          setSize(next.size)
        } else if (g.type === 'pinch' && touches.length === 2) {
          e.preventDefault()
          const d = dist(touches[0], touches[1])
          if (!g.distance) return
          const scale = g.distance / d
          const nextSize = Math.round(g.size * scale)
          const mid = g.start + g.size / 2
          const next = clamp(Math.round(mid - nextSize / 2), nextSize, len)
          setStart(next.start)
          setSize(next.size)
        }
      }

      const onTouchEnd = () => {
        const g = gesture.current
        if (g?.type === 'pan' && !g.moved) {
          onTapRef.current?.()
        }
        gesture.current = null
      }

      node._alerteTouchStart = onTouchStart
      node._alerteTouchMove = onTouchMove
      node._alerteTouchEnd = onTouchEnd
      node.addEventListener('touchstart', onTouchStart, { passive: true })
      node.addEventListener('touchmove', onTouchMove, { passive: false })
      node.addEventListener('touchend', onTouchEnd)
      node.addEventListener('touchcancel', onTouchEnd)
    },
    [clamp, reset],
  )

  return {
    start,
    size,
    reset,
    setNode,
    zoomed: length > 0 && size < length,
  }
}
