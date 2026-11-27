import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'

/** Garde les routes app derrière une session API. */
export default function RequireAuth({ children }) {
  const { isLoggedIn, authReady } = useAuth()
  const location = useLocation()

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-base-content/50">
        Connexion serveur…
      </div>
    )
  }

  if (!isLoggedIn) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  return children
}
