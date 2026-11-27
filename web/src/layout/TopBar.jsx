import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Beaker, ClipboardList, Menu, Radio, Timer, Wifi, WifiOff } from 'lucide-react'
import { useMarket } from '../context/MarketContext'
import useSuggestCountdown from '../hooks/useSuggestCountdown'

const LONG_MS = 480
/** Variation absolue (€/$) pour déclencher le flash PnL. */
const PNL_FLASH_ABS = 0.4
const PNL_FLASH_MS = 950

function formatDelta(delta) {
  const sign = delta > 0 ? '+' : ''
  const abs = Math.abs(delta)
  const digits = abs >= 10 ? 1 : 2
  return `${sign}${delta.toFixed(digits)}`
}

export default function TopBar({
  online,
  labLive = false,
  bilanPending = 0,
  openCount = 0,
  floatPnl = 0,
  onOpenMenu,
}) {
  const navigate = useNavigate()
  const { refreshSuggest, suggestLoading, wsConnected } = useMarket()
  const scanCd = useSuggestCountdown()
  const pressTimer = useRef(null)
  const longDone = useRef(false)
  const prevPnl = useRef(null)
  const flashTimer = useRef(null)
  const [pnlFlash, setPnlFlash] = useState(null)
  const hasLivePos = openCount > 0

  const triggerFlash = (delta) => {
    setPnlFlash({ delta, key: Date.now() })
    if (flashTimer.current) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setPnlFlash(null), PNL_FLASH_MS)
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(delta > 0 ? [8, 20, 8] : [18])
      }
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!hasLivePos) {
      prevPnl.current = null
      setPnlFlash(null)
      return
    }

    const next = Number(floatPnl) || 0
    const prev = prevPnl.current
    prevPnl.current = next

    if (prev == null || !Number.isFinite(prev)) return

    const delta = next - prev
    if (Math.abs(delta) < PNL_FLASH_ABS) return
    triggerFlash(delta)
  }, [floatPnl, hasLivePos])

  useEffect(() => {
    const onNudge = (ev) => {
      const delta = Number(ev?.detail?.delta)
      if (!Number.isFinite(delta) || delta === 0) {
        triggerFlash(0.01)
        return
      }
      triggerFlash(delta)
    }
    window.addEventListener('alerte:pnl-nudge', onNudge)
    return () => window.removeEventListener('alerte:pnl-nudge', onNudge)
  }, [])

  const clearPress = () => {
    if (pressTimer.current) {
      window.clearTimeout(pressTimer.current)
      pressTimer.current = null
    }
  }

  const onBilanDown = (e) => {
    // ignore clic droit / souris non primaire
    if (e.button != null && e.button !== 0) return
    longDone.current = false
    clearPress()
    pressTimer.current = window.setTimeout(() => {
      longDone.current = true
      try {
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(12)
        }
      } catch {
        /* ignore */
      }
      navigate('/bilan?filter=unjudged')
    }, LONG_MS)
  }

  const onBilanUp = (e) => {
    clearPress()
    if (longDone.current) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const onBilanClick = (e) => {
    if (longDone.current) {
      e.preventDefault()
      longDone.current = false
    }
  }

  const onScanTap = () => {
    if (suggestLoading || scanCd.scanning) return
    refreshSuggest({ toast: true })
  }

  return (
    <div className="flex items-center justify-between gap-2 py-1 sm:gap-3">
      <button
        type="button"
        aria-label="Ouvrir le menu"
        className="btn btn-ghost btn-square btn-sm text-base-content/80"
        onClick={onOpenMenu}
      >
        <Menu className="size-6" strokeWidth={2.25} />
      </button>

      <div className="min-w-0 flex-1 text-center">
        <div className="flex items-center justify-center gap-2">
          <p className="text-2xl font-extrabold tracking-tight text-primary">Alerte</p>
          {hasLivePos ? (
            <Link
              to="/positions"
              className="badge badge-error badge-sm gap-1 border-error/40 bg-error/15 px-1.5 font-semibold tracking-wide text-error"
              aria-label={`${openCount} position${openCount > 1 ? 's' : ''} ouverte${openCount > 1 ? 's' : ''}`}
              title="Positions ouvertes"
            >
              <Radio className="size-2.5 animate-pulse" />
              LIVE
              {openCount > 1 ? (
                <span className="tabular-nums opacity-80">{openCount}</span>
              ) : null}
            </Link>
          ) : null}
          {hasLivePos && pnlFlash ? (
            <span
              key={pnlFlash.key}
              className={`mono animate-pnl-flash text-[11px] font-semibold tabular-nums ${
                pnlFlash.delta >= 0 ? 'text-success' : 'text-error'
              }`}
              aria-live="polite"
            >
              {formatDelta(pnlFlash.delta)}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onScanTap}
          disabled={suggestLoading || scanCd.scanning}
          className="mt-0.5 inline-flex items-center justify-center gap-1 text-[11px] text-base-content/50 transition hover:text-primary disabled:opacity-60"
          aria-label={
            scanCd.scanning
              ? 'Scan suggestion en cours'
              : `Prochain scan suggestion ${scanCd.label}. Appuyer pour relancer`
          }
          title="Scan suggestion (~3 min) — tap pour relancer"
        >
          <Timer className={`size-3 opacity-70 ${scanCd.scanning ? 'animate-spin' : ''}`} />
          <span className="tabular-nums">
            {scanCd.scanning ? 'scan…' : `sugg. ${scanCd.label}`}
          </span>
          <span className="text-base-content/35">· tap</span>
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
        <Link
          to="/labo"
          aria-label={labLive ? 'Labo — suggestion live' : 'Labo'}
          className={`btn btn-ghost btn-square btn-sm relative ${
            labLive ? 'text-success' : 'text-base-content/70'
          }`}
        >
          <Beaker className="size-5" />
          {labLive ? (
            <span className="absolute top-1 right-1 flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-success" />
            </span>
          ) : null}
        </Link>

        <Link
          to="/bilan"
          aria-label={
            bilanPending > 0
              ? `Bilan — ${bilanPending} non jugés. Appui long : À juger`
              : 'Bilan. Appui long : À juger'
          }
          title="Appui long → À juger"
          className="btn btn-ghost btn-square btn-sm relative touch-manipulation text-base-content/70"
          onPointerDown={onBilanDown}
          onPointerUp={onBilanUp}
          onPointerLeave={clearPress}
          onPointerCancel={clearPress}
          onClick={onBilanClick}
          onContextMenu={(e) => e.preventDefault()}
        >
          <ClipboardList className="size-5" />
          {bilanPending > 0 ? (
            <span className="badge badge-primary absolute -top-0.5 -right-0.5 badge-xs h-4 min-w-4 px-1 tabular-nums">
              {bilanPending > 9 ? '9+' : bilanPending}
            </span>
          ) : null}
        </Link>

        <span
          className={`inline-flex size-2.5 rounded-full ${
            wsConnected ? 'bg-success' : 'bg-base-content/30'
          }`}
          title={wsConnected ? 'Push WebSocket actif' : 'Polling HTTP (pas de push)'}
          aria-label={wsConnected ? 'Push actif' : 'Polling'}
        />

        {/* Petit écran : point Off seulement. ≥400px : badge complet */}
        {!online ? (
          <span
            className="inline-flex size-2.5 rounded-full bg-error min-[400px]:hidden"
            title="MT5 hors ligne"
            aria-label="MT5 hors ligne"
          />
        ) : null}

        <div
          className={`badge hidden gap-1 min-[400px]:inline-flex ${
            online ? 'badge-outline border-primary/35 text-primary' : 'badge-error'
          }`}
        >
          {online ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
          {online ? 'MT5' : 'Off'}
        </div>
      </div>
    </div>
  )
}
