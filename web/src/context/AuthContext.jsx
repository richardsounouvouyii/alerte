import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { getApiToken, getJson, postJson, setApiToken } from '../lib/api'

const STORAGE_KEY = 'alerte.auth.v1'
const LIVE_PASS_KEY = 'alerte.livePassword'
const LIVE_PIN_KEY = 'alerte.livePin.v1'
export const DEFAULT_LIVE_PASSWORD = 'ALERTE'
const REFRESH_BEFORE_SEC = 60 * 60 * 2 // 2 h avant expiry

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
  } catch {
    return null
  }
}

function readLivePassword() {
  try {
    return localStorage.getItem(LIVE_PASS_KEY) || ''
  } catch {
    return ''
  }
}

function readLivePin() {
  try {
    return localStorage.getItem(LIVE_PIN_KEY) || ''
  } catch {
    return ''
  }
}

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => loadSession())
  const [livePassword, setLivePasswordState] = useState(() => readLivePassword())
  const [livePin, setLivePinState] = useState(() => readLivePin())
  const [liveIsDefault, setLiveIsDefault] = useState(true)
  const [liveMustConfirm, setLiveMustConfirm] = useState(false)
  const [passwordConfigured, setPasswordConfigured] = useState(true)
  const [authReady, setAuthReady] = useState(false)

  const persistSession = useCallback((next, token) => {
    setApiToken(token)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    setSession(next)
    return next
  }, [])

  const syncLiveFromServer = useCallback(async () => {
    if (!getApiToken()) return null
    try {
      const me = await getJson('/api/auth/me')
      const isDefault = Boolean(me.live_is_default)
      setLiveIsDefault(isDefault)
      const cached = readLivePassword()
      // Cache local périmé / défaut alors que serveur a changé
      if (!isDefault && (!cached || cached === DEFAULT_LIVE_PASSWORD)) {
        try {
          localStorage.removeItem(LIVE_PASS_KEY)
        } catch {
          /* ignore */
        }
        setLivePasswordState('')
        setLiveMustConfirm(true)
      } else {
        setLiveMustConfirm(false)
      }
      return me
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const st = await getJson('/api/auth/status')
        if (!cancelled) setPasswordConfigured(Boolean(st.configured))
      } catch {
        if (!cancelled) setPasswordConfigured(false)
      } finally {
        if (!cancelled) setAuthReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onLost = () => {
      setSession(null)
      try {
        localStorage.removeItem(STORAGE_KEY)
      } catch {
        /* ignore */
      }
    }
    window.addEventListener('alerte:auth-lost', onLost)
    return () => window.removeEventListener('alerte:auth-lost', onLost)
  }, [])

  // Refresh token + sync mdp Live flags
  useEffect(() => {
    if (!session || !getApiToken()) return undefined
    let cancelled = false

    const tick = async () => {
      const me = await syncLiveFromServer()
      if (cancelled) return
      const exp = Number(session.expiresAt || me?.exp || 0)
      const now = Math.floor(Date.now() / 1000)
      if (exp && exp - now < REFRESH_BEFORE_SEC) {
        try {
          const data = await postJson('/api/auth/refresh', {})
          if (cancelled || !data?.token) return
          persistSession(
            {
              ...session,
              email: data.email || session.email,
              expiresAt: data.expires_at,
            },
            data.token,
          )
        } catch {
          /* leave session ; 401 géré ailleurs */
        }
      }
    }

    tick()
    const id = window.setInterval(tick, 15 * 60 * 1000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [session, syncLiveFromServer, persistSession])

  const login = useCallback(
    async (email, password, { livePassword: setupLive } = {}) => {
      const cleanEmail = (email || '').trim() || 'trader@alerte.local'
      const cleanPass = String(password || '')
      if (cleanPass.length < 4) {
        throw new Error('Mot de passe trop court (min. 4)')
      }
      if (!passwordConfigured && cleanPass.toUpperCase() === DEFAULT_LIVE_PASSWORD) {
        throw new Error('Choisis un mot de passe différent du défaut ALERTE')
      }

      let data
      if (!passwordConfigured) {
        const live =
          String(setupLive || '').trim() ||
          (livePassword && livePassword !== DEFAULT_LIVE_PASSWORD ? livePassword : '')
        if (!live || live.toUpperCase() === DEFAULT_LIVE_PASSWORD) {
          throw new Error('Choisis aussi un mdp Live différent de ALERTE')
        }
        data = await postJson('/api/auth/setup', {
          email: cleanEmail,
          password: cleanPass,
          live_password: live,
        })
        localStorage.setItem(LIVE_PASS_KEY, live)
        setLivePasswordState(live)
        setPasswordConfigured(true)
      } else {
        data = await postJson('/api/auth/login', {
          email: cleanEmail,
          password: cleanPass,
        })
      }

      const next = {
        email: data.email || cleanEmail,
        name: data.name || cleanEmail.split('@')[0] || 'Trader',
        loggedInAt: new Date().toISOString(),
        expiresAt: data.expires_at,
      }
      persistSession(next, data.token)
      await syncLiveFromServer()
      return next
    },
    [passwordConfigured, livePassword, persistSession, syncLiveFromServer],
  )

  const logout = useCallback(() => {
    setApiToken('')
    localStorage.removeItem(STORAGE_KEY)
    setSession(null)
  }, [])

  const changeAppPassword = useCallback(async (current, nextPass) => {
    if (String(nextPass || '').toUpperCase() === DEFAULT_LIVE_PASSWORD) {
      throw new Error('Choisis un mot de passe différent du défaut ALERTE')
    }
    await postJson('/api/auth/password', {
      current,
      new_password: nextPass,
    })
    setPasswordConfigured(true)
  }, [])

  const setLivePassword = useCallback(async (pwd) => {
    const clean = String(pwd || '').trim()
    if (clean.length < 4) {
      throw new Error('Mot de passe live trop court (min. 4)')
    }
    if (clean.toUpperCase() === DEFAULT_LIVE_PASSWORD) {
      throw new Error('Choisis un mdp Live différent du défaut ALERTE')
    }
    if (getApiToken()) {
      await postJson('/api/auth/live-password', { live_password: clean })
    }
    localStorage.setItem(LIVE_PASS_KEY, clean)
    setLivePasswordState(clean)
    setLiveIsDefault(false)
    setLiveMustConfirm(false)
  }, [])

  const setLivePin = useCallback((pin) => {
    const clean = String(pin || '').replace(/\D/g, '')
    if (clean && (clean.length < 4 || clean.length > 6)) {
      throw new Error('PIN appareil : 4 à 6 chiffres')
    }
    if (clean) localStorage.setItem(LIVE_PIN_KEY, clean)
    else localStorage.removeItem(LIVE_PIN_KEY)
    setLivePinState(clean)
  }, [])

  const value = useMemo(
    () => ({
      session,
      isLoggedIn: Boolean(session && getApiToken()),
      passwordConfigured,
      authReady,
      login,
      logout,
      changeAppPassword,
      livePassword,
      setLivePassword,
      liveIsDefault,
      liveMustConfirm,
      livePin,
      setLivePin,
      syncLiveFromServer,
    }),
    [
      session,
      passwordConfigured,
      authReady,
      login,
      logout,
      changeAppPassword,
      livePassword,
      setLivePassword,
      liveIsDefault,
      liveMustConfirm,
      livePin,
      setLivePin,
      syncLiveFromServer,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth doit être utilisé dans AuthProvider')
  return ctx
}

export { LIVE_PASS_KEY, LIVE_PIN_KEY }
