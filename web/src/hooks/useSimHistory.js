import { useCallback, useState } from 'react'

const KEY = 'alerte.simHistory.v2'
const MAX = 20

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

/** Nom lisible : SIMU-SELL-17:29 ou LIVE-BUY-17:29 */
export function makeSimName({ live, action, at } = {}) {
  const kind = live ? 'LIVE' : 'SIMU'
  const side = String(action || 'WAIT').toUpperCase()
  const hhmm = String(at || new Date().toISOString()).slice(11, 16) || '--:--'
  return `${kind}-${side}-${hhmm}`
}

export default function useSimHistory() {
  const [items, setItems] = useState(load)

  const push = useCallback((entry) => {
    setItems((prev) => {
      const at = new Date().toISOString()
      const name = entry.name || makeSimName({ live: entry.live, action: entry.action, at })
      const next = [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          at,
          name,
          ...entry,
          name, // force after spread
        },
        ...prev,
      ].slice(0, MAX)
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const clear = useCallback(() => {
    setItems([])
    try {
      localStorage.removeItem(KEY)
    } catch {
      /* ignore */
    }
  }, [])

  return { items, push, clear }
}
