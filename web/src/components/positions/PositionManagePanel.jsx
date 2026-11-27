import { useEffect, useState } from 'react'
import { Check, LoaderCircle, Pencil, XCircle } from 'lucide-react'
import LiveOrderGate from '../trade/LiveOrderGate'
import { formatLiveError, postJson } from '../../lib/api'
import { useAuth } from '../../context/AuthContext'
import { useMarket } from '../../context/MarketContext'
import { useToast } from '../../context/ToastContext'

function fmtPrice(n) {
  if (n == null || Number.isNaN(Number(n))) return ''
  return Number(n).toFixed(5)
}

/**
 * Fermer / modifier SL·TP — simulation par défaut, Live via gate.
 */
export default function PositionManagePanel({ position, onClosed }) {
  const { refreshLight } = useMarket()
  const { livePassword } = useAuth()
  const { showToast } = useToast()
  const [sl, setSl] = useState('')
  const [tp, setTp] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState(null) // null | 'close' | 'partial' | 'modify'
  const [lastNote, setLastNote] = useState(null)

  const openVol = Number(position?.volume || 0)
  const canPartial = openVol >= 0.02
  const halfVol = canPartial
    ? Math.max(0.01, Math.round((openVol / 2) * 100) / 100)
    : null

  useEffect(() => {
    if (!position) return
    setSl(fmtPrice(position.sl) || '')
    setTp(fmtPrice(position.tp) || '')
    setMode(null)
    setLastNote(null)
  }, [position?.ticket, position?.sl, position?.tp])

  if (!position) return null

  const ticket = Number(position.ticket)

  const simulateClose = async (volume = null) => {
    setBusy(true)
    try {
      const payload = {
        ticket,
        dry_run: true,
        confirm: false,
      }
      if (volume != null) payload.volume = Number(volume)
      const data = await postJson('/api/trade/close', payload)
      setLastNote(data)
      showToast(data.note || 'Simulation fermeture', {
        tone: data.ok ? 'success' : 'error',
      })
    } catch (e) {
      showToast(e.message || 'Simulation impossible', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const executeCloseLive = async (volume = null, passwordFromGate = null) => {
    setBusy(true)
    try {
      const payload = {
        ticket,
        dry_run: false,
        confirm: true,
        live_password: passwordFromGate || livePassword,
      }
      if (volume != null) payload.volume = Number(volume)
      const data = await postJson('/api/trade/close', payload)
      setLastNote(data)
      const partial = Boolean(data.partial)
      showToast(
        data.note ||
          (data.ok
            ? partial
              ? 'Moitié fermée — runner laissé'
              : 'Position fermée'
            : 'Fermeture refusée'),
        {
          tone: data.ok && data.sent ? 'success' : 'error',
          haptic: true,
        },
      )
      await refreshLight({ forceAccount: true })
      if (data.ok && data.sent && !partial) onClosed?.()
    } catch (e) {
      const fmt = formatLiveError(e)
      showToast(fmt.message || 'Fermeture impossible', { tone: fmt.tone })
    } finally {
      setBusy(false)
    }
  }

  const simulateModify = async () => {
    const payload = {
      ticket,
      dry_run: true,
      confirm: false,
    }
    if (sl !== '') payload.sl = Number(sl)
    if (tp !== '') payload.tp = Number(tp)
    if (payload.sl == null && payload.tp == null) {
      showToast('Indique un SL ou un TP', { tone: 'error' })
      return
    }
    setBusy(true)
    try {
      const data = await postJson('/api/trade/modify', payload)
      setLastNote(data)
      showToast(data.note || 'Simulation modify', {
        tone: data.ok ? 'success' : 'error',
      })
    } catch (e) {
      showToast(e.message || 'Simulation modify impossible', { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const executeModifyLive = async (passwordFromGate = null) => {
    const payload = {
      ticket,
      dry_run: false,
      confirm: true,
      live_password: passwordFromGate || livePassword,
    }
    if (sl !== '') payload.sl = Number(sl)
    if (tp !== '') payload.tp = Number(tp)
    if (payload.sl == null && payload.tp == null) {
      showToast('Indique un SL ou un TP', { tone: 'error' })
      return
    }
    setBusy(true)
    try {
      const data = await postJson('/api/trade/modify', payload)
      setLastNote(data)
      showToast(data.note || (data.ok ? 'SL/TP mis à jour' : 'Modify refusé'), {
        tone: data.ok && data.sent ? 'success' : 'error',
        haptic: true,
      })
      await refreshLight({ forceAccount: true })
    } catch (e) {
      const fmt = formatLiveError(e)
      showToast(fmt.message || 'Modify impossible', { tone: fmt.tone })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-4 rounded-2xl border border-base-300/70 bg-base-200/50 p-3">
      <p className="mb-2 text-[11px] font-semibold tracking-wide text-base-content/45 uppercase">
        Gérer la position
      </p>
      <p className="mb-3 text-xs text-base-content/55">
        Simulation d’abord. Ordre réel = mdp + slide.
      </p>

      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={`btn btn-sm gap-1 ${mode === 'modify' ? 'btn-primary' : 'btn-ghost border border-base-300'}`}
          onClick={() => setMode(mode === 'modify' ? null : 'modify')}
        >
          <Pencil className="size-3.5" />
          Modifier SL/TP
        </button>
        {canPartial ? (
          <button
            type="button"
            className={`btn btn-sm gap-1 ${mode === 'partial' ? 'btn-warning' : 'btn-ghost border border-warning/40'}`}
            onClick={() => setMode(mode === 'partial' ? null : 'partial')}
          >
            Partial 50%
          </button>
        ) : null}
        <button
          type="button"
          className={`btn btn-sm gap-1 ${mode === 'close' ? 'btn-error' : 'btn-ghost border border-error/30 text-error'}`}
          onClick={() => setMode(mode === 'close' ? null : 'close')}
        >
          <XCircle className="size-3.5" />
          Fermer
        </button>
      </div>

      {mode === 'modify' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="form-control">
              <span className="mb-1 text-[10px] text-error/80">Stop Loss</span>
              <input
                type="number"
                step="0.00001"
                className="input input-bordered input-sm mono w-full"
                value={sl}
                onChange={(e) => setSl(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="form-control">
              <span className="mb-1 text-[10px] text-success/80">Take Profit</span>
              <input
                type="number"
                step="0.00001"
                className="input input-bordered input-sm mono w-full"
                value={tp}
                onChange={(e) => setTp(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm w-full gap-2"
            onClick={simulateModify}
            disabled={busy}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
            Simuler modify
          </button>
          <LiveOrderGate
            busy={busy}
            onConfirmLive={(pwd) => executeModifyLive(pwd)}
          />
        </div>
      ) : null}

      {mode === 'partial' && halfVol != null ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-base-content/70">
            Ferme <span className="mono font-medium">{halfVol}</span> lot · garde{' '}
            <span className="mono font-medium">{(openVol - halfVol).toFixed(2)}</span> en
            runner · #{ticket}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm w-full gap-2"
            onClick={() => simulateClose(halfVol)}
            disabled={busy}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
            Simuler partial
          </button>
          <LiveOrderGate
            busy={busy}
            onConfirmLive={(pwd) => executeCloseLive(halfVol, pwd)}
          />
        </div>
      ) : null}

      {mode === 'close' ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-xs text-base-content/70">
            Ferme #{ticket} · {position.type} · {position.volume} lot · PnL{' '}
            <span className="mono font-medium">
              {Number(position.profit) >= 0 ? '+' : ''}
              {Number(position.profit || 0).toFixed(2)}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm w-full gap-2"
            onClick={() => simulateClose()}
            disabled={busy}
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}
            Simuler fermeture
          </button>
          <LiveOrderGate
            busy={busy}
            onConfirmLive={(pwd) => executeCloseLive(null, pwd)}
          />
        </div>
      ) : null}

      {lastNote?.note ? (
        <p
          className={`mono mt-3 text-[11px] leading-relaxed ${
            lastNote.ok ? 'text-success' : 'text-error'
          }`}
        >
          {lastNote.dry_run === false ? (
            <span className="badge badge-error badge-xs mr-1">LIVE</span>
          ) : (
            <span className="badge badge-warning badge-xs mr-1">Simu</span>
          )}
          {lastNote.note}
        </p>
      ) : null}
    </div>
  )
}
