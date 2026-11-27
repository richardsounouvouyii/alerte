import { useEffect, useState } from 'react'
import { Download, X } from 'lucide-react'
import { isStandalonePwa } from '../../lib/pwa'

const DISMISS_KEY = 'alerte.installBanner.dismissed'

export default function InstallBanner() {
  const [deferred, setDeferred] = useState(null)
  const [visible, setVisible] = useState(false)
  const [iosHint, setIosHint] = useState(false)

  useEffect(() => {
    if (isStandalonePwa()) return
    try {
      if (localStorage.getItem(DISMISS_KEY) === '1') return
    } catch {
      /* ignore */
    }

    const ua = navigator.userAgent || ''
    const isIos = /iphone|ipad|ipod/i.test(ua)
    const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua)
    if (isIos && isSafari) {
      setIosHint(true)
      setVisible(true)
    }

    const onPrompt = (e) => {
      e.preventDefault()
      setDeferred(e)
      setVisible(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (!visible) return null

  const dismiss = () => {
    setVisible(false)
    try {
      localStorage.setItem(DISMISS_KEY, '1')
    } catch {
      /* ignore */
    }
  }

  const install = async () => {
    if (!deferred) return
    deferred.prompt()
    await deferred.userChoice
    setDeferred(null)
    setVisible(false)
  }

  return (
    <div className="mb-3 rounded-2xl border border-primary/30 bg-primary/10 px-3 py-2.5">
      <div className="flex items-start gap-2">
        <Download className="mt-0.5 size-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Installer Alerte</p>
          <p className="text-[11px] text-base-content/55">
            {deferred
              ? 'Ajoute l’app pour un accès rapide sur mobile'
              : iosHint
                ? 'Safari → Partager → Sur l’écran d’accueil'
                : 'Utilise le bouton Installer dans la barre d’adresse Chrome'}
          </p>
          {deferred ? (
            <button type="button" className="btn btn-primary btn-xs mt-2" onClick={install}>
              Installer
            </button>
          ) : null}
        </div>
        <button type="button" className="btn btn-ghost btn-xs btn-square" onClick={dismiss} aria-label="Fermer">
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}
