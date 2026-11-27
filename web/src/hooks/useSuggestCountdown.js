import { useEffect, useState } from 'react'
import { useMarket } from '../context/MarketContext'

function formatRemain(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${m}:${String(r).padStart(2, '0')}`
}

/** Compte à rebours jusqu’au prochain scan auto de suggestions. */
export default function useSuggestCountdown() {
  const { nextSuggestAt, suggestLoading } = useMarket()
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const remainMs = Math.max(0, (nextSuggestAt || 0) - now)
  const due = remainMs <= 0

  return {
    remainMs,
    label: suggestLoading ? 'scan…' : due ? 'imminent' : formatRemain(remainMs),
    due,
    scanning: Boolean(suggestLoading),
  }
}
