import { useEffect, useRef } from 'react'
import { ensureNotifyPermission, playProximityChord, pushNotify } from '../lib/alertSound'
import { useToast } from '../context/ToastContext'

const THRESHOLD = 0.28 // 28% restant vers SL ou TP
const COOLDOWN_MS = 90_000

/**
 * Alerte son + toast (+ notif) quand une position live approche SL/TP.
 */
export default function useProximityAlerts(positions = []) {
  const { showToast } = useToast()
  const lastRef = useRef({})

  useEffect(() => {
    ensureNotifyPermission()
  }, [])

  useEffect(() => {
    if (!positions.length) return

    for (const p of positions) {
      const open = Number(p.price_open)
      const now = Number(p.price_current)
      const sl = Number(p.sl) || 0
      const tp = Number(p.tp) || 0
      if (!open || !now) continue

      const isBuy = p.type === 'BUY'
      const risk = sl ? Math.abs(open - sl) : null
      const reward = tp ? Math.abs(tp - open) : null
      const move = isBuy ? now - open : open - now

      let kind = null
      let pctLeft = 1

      if (reward && move >= 0) {
        const progress = move / reward
        pctLeft = 1 - progress
        if (pctLeft <= THRESHOLD && pctLeft >= 0) kind = 'tp'
      } else if (risk && move < 0) {
        const progress = Math.abs(move) / risk
        pctLeft = 1 - progress
        if (pctLeft <= THRESHOLD && pctLeft >= 0) kind = 'sl'
      }

      // aussi si distance en pips <= 5
      if (!kind) {
        if (p.tp_pips != null && p.tp_pips <= 5) kind = 'tp'
        if (p.sl_pips != null && p.sl_pips <= 5) kind = 'sl'
      }

      if (!kind) continue

      const key = `${p.ticket}:${kind}`
      const last = lastRef.current[key] || 0
      if (Date.now() - last < COOLDOWN_MS) continue
      lastRef.current[key] = Date.now()

      const label = kind === 'tp' ? 'TP' : 'SL'
      const msg = `#${p.ticket} approche ${label} (${Math.max(0, pctLeft * 100).toFixed(0)}% restant)`
      showToast(msg, {
        tone: kind === 'tp' ? 'success' : 'error',
        haptic: true,
        duration: 4500,
      })
      playProximityChord(kind)
      pushNotify(`Alerte ${label}`, msg)
    }
  }, [positions, showToast])
}
