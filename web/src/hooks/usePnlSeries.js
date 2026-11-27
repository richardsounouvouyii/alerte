import { useEffect, useState } from 'react'

const MAX_POINTS = 18
const STORAGE_KEY = 'alerte.pnlSeries.v1'

function loadStore() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '{}')
  } catch {
    return {}
  }
}

function saveStore(store) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    /* ignore quota */
  }
}

/** Conserve une mini série PnL par ticket (rafraîchie avec le polling). */
export default function usePnlSeries(positions = []) {
  const [seriesMap, setSeriesMap] = useState(() => loadStore())

  useEffect(() => {
    if (!positions.length) return

    setSeriesMap((prev) => {
      const next = { ...prev }
      const liveTickets = new Set()

      for (const p of positions) {
        const key = String(p.ticket)
        liveTickets.add(key)
        const profit = Number(p.profit || 0)
        const arr = Array.isArray(next[key]) ? [...next[key]] : []
        const last = arr[arr.length - 1]
        if (last == null || last !== profit) {
          arr.push(profit)
          if (arr.length > MAX_POINTS) arr.shift()
        }
        next[key] = arr
      }

      for (const key of Object.keys(next)) {
        if (!liveTickets.has(key)) delete next[key]
      }

      saveStore(next)
      return next
    })
  }, [positions])

  return seriesMap
}
