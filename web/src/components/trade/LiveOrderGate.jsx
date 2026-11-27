import { useState } from 'react'
import { Lock, ShieldAlert } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import SlideToConfirm from './SlideToConfirm'

/** Ordre réel MT5 branché — exige mdp + case + slide (+ PIN si configuré). */
export const LIVE_ORDERS_ENABLED = true

/**
 * Double confirm Live : mot de passe + acknowledgement + slide.
 */
export default function LiveOrderGate({
  onConfirmLive,
  busy = false,
  disabled = false,
  disabledReason = 'Termine d’abord la revue',
}) {
  const { livePassword, livePin, liveMustConfirm } = useAuth()
  const [password, setPassword] = useState('')
  const [pin, setPin] = useState('')
  const [riskAck, setRiskAck] = useState(false)

  const typed = password.trim()
  const passwordOk = typed.length >= 4
  const pinRequired = Boolean(livePin)
  const pinOk = !pinRequired || pin === livePin
  const canSlide =
    LIVE_ORDERS_ENABLED && !disabled && passwordOk && pinOk && riskAck && !busy

  return (
    <div className="rounded-2xl border border-error/35 bg-error/5 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="size-4 text-error" />
          <p className="text-xs font-semibold tracking-wide text-error/90 uppercase">
            Ordre réel MT5
          </p>
        </div>
        <span className="badge badge-error badge-sm">LIVE</span>
      </div>

      <div className="mb-3 flex items-start gap-2 rounded-xl border border-error/30 bg-error/10 px-3 py-2">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-error" />
        <p className="text-xs text-base-content/70">
          Envoie un vrai ordre sur le compte connecté. Mot de passe + case + glisser
          obligatoires.
          {liveMustConfirm ? ' Re-saisis le mdp Live (cache local périmé).' : ''}
        </p>
      </div>

      <label className="mb-2 block">
        <span className="text-[10px] text-base-content/45">Mot de passe live</span>
        <input
          type="password"
          className="input input-bordered input-sm mt-1 w-full"
          placeholder="••••••••"
          value={password}
          disabled={!LIVE_ORDERS_ENABLED || busy || disabled}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="off"
        />
      </label>

      {pinRequired ? (
        <label className="mb-2 block">
          <span className="text-[10px] text-base-content/45">PIN appareil</span>
          <input
            type="password"
            inputMode="numeric"
            className="input input-bordered input-sm mt-1 w-full"
            placeholder="••••"
            value={pin}
            disabled={!LIVE_ORDERS_ENABLED || busy || disabled}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            autoComplete="off"
          />
        </label>
      ) : null}

      <label className="mb-3 flex items-start gap-2 text-xs text-base-content/70">
        <input
          type="checkbox"
          className="checkbox checkbox-error checkbox-xs mt-0.5"
          checked={riskAck}
          disabled={!LIVE_ORDERS_ENABLED || busy || disabled}
          onChange={(e) => setRiskAck(e.target.checked)}
        />
        <span>Je confirme un ordre réel (pas une simulation)</span>
      </label>

      <SlideToConfirm
        enabled={canSlide}
        lockedLabel={
          disabled
            ? disabledReason
            : !passwordOk
              ? 'Mot de passe requis'
              : !pinOk
                ? 'PIN appareil incorrect'
                : !riskAck
                  ? 'Coche la case risque'
                  : 'Glisser pour envoyer'
        }
        label="Glisser pour ordre réel"
        tone="danger"
        onConfirm={() => {
          onConfirmLive?.(password)
          setPassword('')
          setPin('')
          setRiskAck(false)
        }}
      />
      <p className="mt-2 text-center text-[10px] text-base-content/40">
        Vérifié par l’API · réglable dans Compte
        {typed && livePassword && typed !== livePassword ? ' · différent du cache local' : ''}
      </p>
    </div>
  )
}
