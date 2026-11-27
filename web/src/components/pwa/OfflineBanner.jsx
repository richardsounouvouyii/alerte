import { WifiOff } from 'lucide-react'

export default function OfflineBanner({ show }) {
  if (!show) return null

  return (
    <div
      role="status"
      className="mb-3 flex items-center gap-2 rounded-2xl border border-warning/35 bg-warning/10 px-3 py-2.5 text-sm"
    >
      <WifiOff className="size-4 shrink-0 text-warning" />
      <div>
        <p className="font-medium text-warning">API hors ligne</p>
        <p className="text-[11px] text-base-content/55">
          Le PC / FastAPI (:8000) est injoignable. Vérifie le réseau et relance l’API.
        </p>
      </div>
    </div>
  )
}
