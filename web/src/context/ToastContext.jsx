import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { Check, CircleAlert, X } from 'lucide-react'

const ToastContext = createContext(null)

function triggerHaptic(pattern = [12, 40, 18]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern)
    }
  } catch {
    /* desktop / permission */
  }
}

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)

  const hide = useCallback(() => setToast(null), [])

  const showToast = useCallback(
    (message, { tone = 'info', duration = 3200, haptic = false } = {}) => {
      const id = Date.now()
      setToast({ id, message, tone })
      if (haptic) {
        // BUY = success (double court), SELL = error (un peu plus marqué)
        triggerHaptic(tone === 'error' ? [18, 30, 18] : [10, 35, 14])
      }
      window.clearTimeout(showToast._t)
      showToast._t = window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current))
      }, duration)
    },
    [],
  )

  const value = useMemo(() => ({ showToast, hide }), [showToast, hide])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <div className="toast toast-top toast-center z-[60] mt-16 w-full max-w-sm px-4">
          <div
            className={`alert alert-soft py-2.5 shadow-lg ${
              toast.tone === 'success'
                ? 'alert-success'
                : toast.tone === 'error'
                  ? 'alert-error'
                  : 'alert-info'
            }`}
          >
            {toast.tone === 'success' ? (
              <Check className="size-4 shrink-0" />
            ) : toast.tone === 'error' ? (
              <CircleAlert className="size-4 shrink-0" />
            ) : null}
            <span className="text-sm">{toast.message}</span>
            <button type="button" className="btn btn-ghost btn-xs btn-square" onClick={hide}>
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast doit être utilisé dans ToastProvider')
  return ctx
}
