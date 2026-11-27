import { useCallback, useEffect, useRef, useState } from 'react'
import { formatLiveError, postJson } from '../lib/api'
import { loadManageSettings } from '../lib/manageSettings'
import { useAuth } from '../context/AuthContext'
import { useMarket } from '../context/MarketContext'
import { useToast } from '../context/ToastContext'

const HISTORY_KEY = 'alerte.manageHistory.v1'
const MAX_HIST = 24

function loadHistory() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function pushHistory(entry) {
  const next = [entry, ...loadHistory()].slice(0, MAX_HIST)
  try {
    sessionStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  return next
}

function kindLabel(kind) {
  const k = String(kind || '')
  if (k === 'partial') return 'Partial 50%'
  if (k === 'trail') return 'Trailing'
  if (k === 'breakeven') return 'Breakeven'
  if (k === 'tp_extend') return 'TP+'
  if (k.startsWith('adverse')) return 'Adverse'
  return k || 'Ajustement'
}

function nudgePnl(delta = 0.5) {
  try {
    window.dispatchEvent(new CustomEvent('alerte:pnl-nudge', { detail: { delta } }))
  } catch {
    /* ignore */
  }
}

/**
 * Scan trailing/BE/adverse/TP+ tant qu'il y a des positions.
 */
export default function usePositionManager() {
  const { openCount, refreshLight, analysis, suggestion } = useMarket()
  const { livePassword } = useAuth()
  const { showToast } = useToast()
  const [settings, setSettings] = useState(() => loadManageSettings())
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState(null)
  const [history, setHistory] = useState(() => loadHistory())
  const busyRef = useRef(false)
  const lastFp = useRef('')

  useEffect(() => {
    const sync = () => setSettings(loadManageSettings())
    window.addEventListener('alerte:manage-settings', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('alerte:manage-settings', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const runManage = useCallback(
    async ({ live = false, toast = true, password = null } = {}) => {
      if (busyRef.current) return null
      busyRef.current = true
      setBusy(true)
      try {
        const signal = analysis?.action || suggestion?.action || null
        const score = analysis?.score ?? suggestion?.score ?? null
        const data = await postJson('/api/trade/manage', {
          dry_run: !live,
          confirm: Boolean(live),
          live_password: live ? password || livePassword : undefined,
          apply_adverse: settings.applyAdverse,
          apply_tp_extend: settings.applyTpExtend,
          apply_partial: settings.applyPartial !== false,
          use_signal: settings.useSignal,
          signal,
          score,
          // Jamais d'annulation auto des LIMIT sauf réglage explicite
          cancel_stale_limits: Boolean(settings.cancelStaleLimits) && Boolean(live),
        })
        setLast(data)

        const updates = (data.actions || []).filter((a) => a.needs_update)
        const applied = (data.actions || []).filter((a) => a.applied || a.partial_applied)
        const fp = updates
          .map(
            (a) =>
              `${a.ticket}:${a.nouveau_sl}:${a.nouveau_tp}:${a.partial_volume}:${a.kind}`,
          )
          .join('|')

        if (updates.length && fp !== lastFp.current) {
          lastFp.current = fp
          const hist = pushHistory({
            at: new Date().toISOString(),
            live: Boolean(live),
            note: data.note,
            actions: updates,
            signal: data.signal,
            score: data.score,
          })
          setHistory(hist)

          if (toast) {
            const first = updates[0]
            const labels = [...new Set(updates.map((a) => kindLabel(a.kind)))].join(' · ')
            const partialHit = updates.some((a) => a.kind === 'partial')
            showToast(
              live
                ? `${labels} · ${data.note || 'Ajustements Live'}`
                : first?.reason || `${labels} · ${data.note || 'Proposé'}`,
              {
                tone: updates.some((a) => a.kind?.startsWith('adverse'))
                  ? 'error'
                  : partialHit
                    ? 'success'
                    : 'success',
                duration: 4800,
                haptic: true,
              },
            )
          }
        }

        const limits = data.pending_limits
        if (toast && limits?.stale > 0) {
          const cancelled = Number(limits.cancelled || 0)
          showToast(
            cancelled > 0
              ? `${cancelled} LIMIT périmé(s) annulé(s)`
              : `${limits.stale} LIMIT périmé(s) détecté(s) — dry_run`,
            {
              tone: cancelled > 0 ? 'success' : 'info',
              duration: 4200,
            },
          )
        }

        if (live && (applied.length || updates.some((a) => a.partial_applied))) {
          nudgePnl(updates.some((a) => a.kind === 'partial') ? 1.2 : 0.6)
          await refreshLight({ forceAccount: true })
        } else if (live) {
          await refreshLight({ forceAccount: true })
        }
        return data
      } catch (e) {
        if (toast) {
          const fmt = live ? formatLiveError(e) : { message: e.message, tone: 'error' }
          showToast(fmt.message || 'Manage impossible', { tone: fmt.tone || 'error' })
        }
        return null
      } finally {
        busyRef.current = false
        setBusy(false)
      }
    },
    [
      settings,
      showToast,
      refreshLight,
      livePassword,
      analysis?.action,
      analysis?.score,
      suggestion?.action,
      suggestion?.score,
    ],
  )

  // Auto-scan dry-run (et live si activé) quand positions ouvertes
  useEffect(() => {
    if (!settings.autoScan || openCount <= 0) return undefined

    const tick = () => {
      runManage({ live: Boolean(settings.autoLive), toast: true })
    }
    tick()
    const id = window.setInterval(tick, settings.intervalMs || 20_000)
    return () => window.clearInterval(id)
  }, [
    settings.autoScan,
    settings.autoLive,
    settings.intervalMs,
    openCount,
    runManage,
  ])

  return {
    settings,
    busy,
    last,
    history,
    runManage,
    proposed: (last?.actions || []).filter((a) => a.needs_update),
  }
}
