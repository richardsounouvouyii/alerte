import { useEffect, useRef, useState } from 'react'
import { getJson, postJson } from '../lib/api'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { isSemiAutoArmed, loadSemiAuto, loadSemiAutoSkips, pushSemiAutoSkip } from '../lib/semiAuto'

const TICK_MS = 180_000 // 3 min — aligné scan suggestion

/**
 * Semi-auto Limits : s’arme seul dès fiabilité OK (sauf pause kill-switch).
 * Place des LIMIT sans slide. Sinon : zéro ordre.
 */
export default function useSemiAuto() {
  const { livePassword, isLoggedIn } = useAuth()
  const { showToast } = useToast()
  const [settings, setSettings] = useState(() => loadSemiAuto())
  const [reliability, setReliability] = useState(null)
  const [lastNote, setLastNote] = useState('')
  const [skipHistory, setSkipHistory] = useState(() => loadSemiAutoSkips())
  const busy = useRef(false)

  useEffect(() => {
    const sync = () => setSettings(loadSemiAuto())
    const syncSkips = () => setSkipHistory(loadSemiAutoSkips())
    window.addEventListener('alerte:semi-auto', sync)
    window.addEventListener('alerte:semi-auto-skips', syncSkips)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('alerte:semi-auto', sync)
      window.removeEventListener('alerte:semi-auto-skips', syncSkips)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const refreshReliability = async () => {
    try {
      const data = await getJson('/api/model/reliability')
      setReliability(data)
      return data
    } catch {
      const fallback = { ready: false, summary: 'Fiabilité illisible' }
      setReliability(fallback)
      return fallback
    }
  }

  useEffect(() => {
    if (!isLoggedIn) return undefined
    let cancelled = false
    ;(async () => {
      if (!cancelled) await refreshReliability()
    })()
    const id = window.setInterval(() => {
      if (!cancelled) refreshReliability()
    }, 10 * 60 * 1000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [isLoggedIn])

  const armed = isSemiAutoArmed(settings, reliability)
  const wasReady = useRef(false)

  // Annonce quand la fiabilité devient verte → démarre seul (sauf pause)
  useEffect(() => {
    if (!reliability) return
    if (reliability.ready && !wasReady.current) {
      wasReady.current = true
      showToast(
        settings.killSwitch === true
          ? 'Fiabilité OK — semi-auto en pause (kill-switch)'
          : 'Fiabilité OK — semi-auto actif (LIMIT ≥ 14, sans toi)',
        { tone: 'success', duration: 6000, haptic: true },
      )
    }
    if (!reliability.ready) wasReady.current = false
  }, [reliability, settings.killSwitch, showToast])

  useEffect(() => {
    if (!armed || !isLoggedIn) return undefined
    if (!livePassword || livePassword.length < 4) {
      showToast('Semi-auto armé mais mdp Live manquant (Compte)', { tone: 'warning' })
      return undefined
    }

    const tick = async () => {
      if (busy.current) return
      // Re-check settings (kill-switch peut avoir changé)
      const liveSettings = loadSemiAuto()
      const rel = reliability || (await refreshReliability())
      if (!isSemiAutoArmed(liveSettings, rel)) return

      busy.current = true
      try {
        const out = await postJson('/api/trade/semi-auto', {
          live_password: livePassword,
          max_lot: liveSettings.maxLot || 0.03,
          min_score: liveSettings.minScore || 14,
        })
        setLastNote(out.note || '')
        if (out.sent) {
          showToast(out.note || 'Semi-auto : LIMIT envoyé', {
            tone: 'success',
            haptic: true,
            duration: 5200,
          })
        } else if (out.skipped) {
          setSkipHistory(pushSemiAutoSkip({ reason: out.reason, note: out.note }))
          if (out.reason === 'news') {
            showToast(out.note || 'Semi-auto bloqué news', { tone: 'warning' })
          }
        } else if (out.ok === false) {
          showToast(out.note || 'Semi-auto refusé', { tone: 'error' })
        }
      } catch (e) {
        showToast(e.message || 'Semi-auto erreur', { tone: 'error' })
      } finally {
        busy.current = false
      }
    }

    tick()
    const id = window.setInterval(tick, TICK_MS)
    return () => window.clearInterval(id)
  }, [armed, isLoggedIn, livePassword, reliability, showToast])

  return {
    settings,
    reliability,
    armed,
    lastNote,
    skipHistory,
    status: armed
      ? 'actif — prend les LIMIT seul (score ≥ 14)'
      : settings.killSwitch === true
        ? 'en pause — kill-switch ON'
        : 'en attente — fiabilité pas encore OK',
  }
}
