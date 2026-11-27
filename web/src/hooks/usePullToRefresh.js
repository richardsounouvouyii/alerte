import { useCallback, useEffect, useRef, useState } from 'react'

const THRESHOLD = 72

export default function usePullToRefresh(onRefresh, { disabled = false } = {}) {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef(0)
  const pulling = useRef(false)

  const run = useCallback(async () => {
    if (!onRefresh || refreshing) return
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
      setPull(0)
    }
  }, [onRefresh, refreshing])

  useEffect(() => {
    if (disabled) return undefined

    const onStart = (e) => {
      if (window.scrollY > 4 || refreshing) return
      startY.current = e.touches[0].clientY
      pulling.current = true
    }

    const onMove = (e) => {
      if (!pulling.current || refreshing) return
      const dy = e.touches[0].clientY - startY.current
      if (dy > 0 && window.scrollY <= 0) {
        setPull(Math.min(dy * 0.45, 110))
      } else {
        setPull(0)
      }
    }

    const onEnd = () => {
      if (!pulling.current) return
      pulling.current = false
      setPull((current) => {
        if (current >= THRESHOLD) {
          queueMicrotask(() => run())
          return current
        }
        return 0
      })
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: true })
    document.addEventListener('touchend', onEnd)
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
    }
  }, [disabled, refreshing, run])

  return {
    pull,
    refreshing,
    ready: pull >= THRESHOLD,
  }
}
