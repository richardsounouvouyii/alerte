import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { getApiToken, getJson, postJson } from '../lib/api'
import { playConfidentChime, playSuggestChime } from '../lib/alertSound'
import {
  fingerprintSuggestion,
  upsertMissed,
} from '../lib/suggestionsStore'
import { isConfidentSetup } from '../lib/tradeMath'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

const MarketContext = createContext(null)
export const SUGGEST_INTERVAL_MS = 180_000 // 3 min — temps pour lire avant le prochain scan

export function MarketProvider({ children }) {
  const { showToast } = useToast()
  const { isLoggedIn } = useAuth()
  const [account, setAccount] = useState(null)
  const [positions, setPositions] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [suggestion, setSuggestion] = useState(null)
  const [suggestLoading, setSuggestLoading] = useState(false)
  const [nextSuggestAt, setNextSuggestAt] = useState(() => Date.now() + SUGGEST_INTERVAL_MS)
  const [journal, setJournal] = useState(null)
  const [history, setHistory] = useState(null)
  const [candles, setCandles] = useState(null)
  const [chartTf, setChartTf] = useState(() => {
    try {
      const saved = localStorage.getItem('alerte.chartTf.v1')
      return ['M5', 'M15', 'H1'].includes(saved) ? saved : 'M5'
    } catch {
      return 'M5'
    }
  })
  const [candlesLoading, setCandlesLoading] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [online, setOnline] = useState(true)
  const [updatedAt, setUpdatedAt] = useState(null)
  const [wsConnected, setWsConnected] = useState(false)
  const wsConnectedRef = useRef(false)
  const lastSuggestFp = useRef(null)
  const prevActiveSuggest = useRef(null)
  const suggestBusy = useRef(false)

  const refreshCandles = useCallback(async (tf = chartTf) => {
    setCandlesLoading(true)
    try {
      const data = await getJson(`/api/candles?tf=${encodeURIComponent(tf)}&count=80`)
      setCandles(data)
    } catch {
      /* chart optionnel */
    } finally {
      setCandlesLoading(false)
    }
  }, [chartTf])

  const refreshLight = useCallback(async ({ forceAccount = false } = {}) => {
    // WS push couvre compte/positions → polling allégé
    const skipLive = wsConnectedRef.current && !forceAccount
    const results = await Promise.allSettled(
      skipLive
        ? [getJson('/api/journal'), getJson('/api/history')]
        : [
            getJson('/api/account'),
            getJson('/api/positions'),
            getJson('/api/journal'),
            getJson('/api/history'),
          ],
    )

    let ok = false
    if (skipLive) {
      const [jour, hist] = results
      if (jour.status === 'fulfilled') {
        setJournal(jour.value)
        ok = true
      }
      if (hist.status === 'fulfilled') {
        setHistory(hist.value)
        ok = true
      }
      if (wsConnectedRef.current) ok = true
    } else {
      const [acc, pos, jour, hist] = results
      if (acc.status === 'fulfilled') {
        setAccount(acc.value)
        ok = true
      }
      if (pos.status === 'fulfilled') {
        setPositions(pos.value)
        ok = true
      }
      if (jour.status === 'fulfilled') setJournal(jour.value)
      if (hist.status === 'fulfilled') setHistory(hist.value)
    }

    if (ok) {
      setUpdatedAt(new Date())
      setOnline(true)
      setError('')
    } else {
      setOnline(false)
      const firstErr = results.find((r) => r.status === 'rejected')
      setError(firstErr?.reason?.message || 'API indisponible — lance FastAPI (:8000)')
    }
  }, [])

  const applySuggestion = useCallback(
    (data, { toast = false } = {}) => {
      setSuggestion(data)
      if (data?.analysis) setAnalysis(data.analysis)

      const fp = fingerprintSuggestion(data)
      const prev = prevActiveSuggest.current
      const prevFp = prev ? fingerprintSuggestion(prev) : null

      // Nouvelle suggestion ou fin de setup → archive l'ancienne non prise dans le Labo
      if (prev && prevFp && prevFp !== fp) {
        upsertMissed(prev, { status: 'missed' })
      }

      if (data?.active && fp) {
        prevActiveSuggest.current = data
        if (lastSuggestFp.current !== fp) {
          const confident =
            isConfidentSetup(data) || isConfidentSetup(data.analysis)
          const scoreLabel =
            data.score > 0 ? `+${data.score}` : String(data.score ?? '—')

          try {
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              // Confiant : pattern plus long / marqué ; sinon discret
              navigator.vibrate(confident ? [35, 45, 35, 45, 70] : [10, 30, 12])
            }
          } catch {
            /* desktop / permission */
          }

          if (confident) playConfidentChime()
          else playSuggestChime()

          if (toast || confident) {
            showToast(
              confident
                ? `Setup confiant ${data.action} · score ${scoreLabel} — prêt à trader`
                : `Suggestion ${data.action} · score ${scoreLabel}`,
              {
                tone: data.action === 'BUY' ? 'success' : 'error',
                duration: confident ? 5200 : 3200,
                haptic: false,
              },
            )
          }
          lastSuggestFp.current = fp
        }
      } else {
        if (prev) upsertMissed(prev, { status: 'missed' })
        prevActiveSuggest.current = null
        lastSuggestFp.current = null
      }
    },
    [showToast],
  )

  const refreshSuggest = useCallback(
    async ({ toast = false } = {}) => {
      if (suggestBusy.current) return null
      suggestBusy.current = true
      setSuggestLoading(true)
      try {
        const data = await getJson('/api/suggest')
        applySuggestion(data, { toast })
        setOnline(true)
        return data
      } catch (e) {
        // ne pas casser le dashboard si suggest échoue (MT5 IPC etc.)
        if (toast) showToast(e.message || 'Suggestion indisponible', { tone: 'error' })
        return null
      } finally {
        suggestBusy.current = false
        setSuggestLoading(false)
        setNextSuggestAt(Date.now() + SUGGEST_INTERVAL_MS)
      }
    },
    [applySuggestion, showToast],
  )

  const archiveCurrentSuggestion = useCallback(() => {
    if (!suggestion?.active) return null
    const entry = upsertMissed(suggestion, { status: 'missed' })
    showToast('Suggestion envoyée au Bilan', { tone: 'info' })
    return entry
  }, [suggestion, showToast])

  const runAnalysis = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getJson('/api/analysis')
      setAnalysis(data)
      await Promise.all([refreshLight(), refreshCandles(), refreshSuggest({ toast: false })])
      setOnline(true)

      const score = data?.score
      const action = data?.action || 'WAIT'
      const scoreLabel =
        score == null ? '—' : score > 0 ? `+${score}` : String(score)
      showToast(`Analyse terminée · score ${scoreLabel} ${action}`, {
        tone: action === 'BUY' ? 'success' : action === 'SELL' ? 'error' : 'info',
        haptic: action === 'BUY' || action === 'SELL',
      })
    } catch (e) {
      setOnline(false)
      setError(e.message || 'Analyse impossible')
      showToast('Analyse impossible', { tone: 'error' })
    } finally {
      setLoading(false)
    }
  }, [refreshLight, refreshCandles, refreshSuggest, showToast])

  const changeChartTf = useCallback(
    (tf) => {
      const next = ['M5', 'M15', 'H1'].includes(tf) ? tf : 'M5'
      setChartTf(next)
      try {
        localStorage.setItem('alerte.chartTf.v1', next)
      } catch {
        /* ignore */
      }
      refreshCandles(next)
    },
    [refreshCandles],
  )

  useEffect(() => {
    refreshLight({ forceAccount: true })
    refreshCandles()
    refreshSuggest({ toast: false })
    const lightId = setInterval(() => {
      refreshLight()
      refreshCandles()
    }, 8000)
    const suggestId = setInterval(() => {
      refreshSuggest({ toast: true })
    }, SUGGEST_INTERVAL_MS)
    return () => {
      clearInterval(lightId)
      clearInterval(suggestId)
    }
  }, [refreshLight, refreshCandles, refreshSuggest])

  const journalRef = useRef(journal)
  journalRef.current = journal

  // Auto-évalue le journal PENDING (~15 min) pour faire avancer la fiabilité sans toi
  useEffect(() => {
    if (!isLoggedIn) return undefined
    let cancelled = false
    const run = async () => {
      try {
        const j = journalRef.current
        const pending = j?.pending_trades ?? j?.outcomes?.PENDING ?? 0
        if (!pending) return
        const data = await postJson('/api/journal/evaluate', {})
        if (cancelled) return
        await refreshLight()
        const n = data?.count ?? 0
        if (n > 0) {
          showToast(`${n} signal${n > 1 ? 's' : ''} journal tranché${n > 1 ? 's' : ''} (auto)`, {
            tone: 'info',
            duration: 3500,
          })
        }
      } catch {
        /* MT5 down — retry plus tard */
      }
    }
    const id = setInterval(run, 15 * 60 * 1000)
    const boot = setTimeout(run, 45_000)
    return () => {
      cancelled = true
      clearInterval(id)
      clearTimeout(boot)
    }
  }, [isLoggedIn, refreshLight, showToast])

  // WebSocket push compte + positions (fallback = polling ci-dessus)
  useEffect(() => {
    if (!isLoggedIn || typeof window === 'undefined') return undefined
    const token = getApiToken()
    if (!token) return undefined

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const url = `${proto}://${window.location.host}/api/ws/live?token=${encodeURIComponent(token)}`
    let ws
    let retryTimer
    let stopped = false

    const setPush = (on) => {
      wsConnectedRef.current = on
      setWsConnected(on)
    }

    const connect = () => {
      if (stopped) return
      try {
        ws = new WebSocket(url)
      } catch {
        setPush(false)
        retryTimer = setTimeout(connect, 5000)
        return
      }

      ws.onopen = () => setPush(true)
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data)
          if (!data?.ok) return
          setPush(true)
          if (data.account) setAccount(data.account)
          if (data.positions) setPositions(data.positions)
          setUpdatedAt(new Date())
          setOnline(true)
        } catch {
          /* ignore */
        }
      }
      ws.onerror = () => {
        /* polling reste actif */
      }
      ws.onclose = () => {
        setPush(false)
        if (stopped) return
        retryTimer = setTimeout(connect, 4000)
      }
    }

    connect()

    return () => {
      stopped = true
      setPush(false)
      clearTimeout(retryTimer)
      try {
        ws?.close()
      } catch {
        /* ignore */
      }
    }
  }, [isLoggedIn])

  const openCount = positions?.positions?.length ?? 0
  const floatPnl = useMemo(
    () => (positions?.positions || []).reduce((s, p) => s + Number(p.profit || 0), 0),
    [positions],
  )

  const value = {
    account,
    positions,
    analysis,
    suggestion,
    suggestLoading,
    nextSuggestAt,
    suggestIntervalMs: SUGGEST_INTERVAL_MS,
    journal,
    history,
    candles,
    candlesLoading,
    chartTf,
    changeChartTf,
    loading,
    error,
    online,
    updatedAt,
    wsConnected,
    openCount,
    floatPnl,
    refreshLight,
    refreshCandles,
    refreshSuggest,
    archiveCurrentSuggestion,
    runAnalysis,
    setError,
  }

  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>
}

export function useMarket() {
  const ctx = useContext(MarketContext)
  if (!ctx) throw new Error('useMarket doit être utilisé dans MarketProvider')
  return ctx
}
