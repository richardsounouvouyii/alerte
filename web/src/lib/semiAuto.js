const KEY = 'alerte.semiAuto.v2'

/** Semi-auto : s’arme tout seul dès que la fiabilité est OK. Kill-switch = pause optionnelle. */
export const DEFAULT_SEMI_AUTO = {
  /**
   * @deprecated — plus besoin : dès que reliability.ready && !killSwitch, c’est armé.
   * Gardé pour compat localStorage.
   */
  enabled: true,
  /** Pause manuelle optionnelle. OFF par défaut → marche sans toi. */
  killSwitch: false,
  /** Uniquement BUY_LIMIT / SELL_LIMIT */
  limitsOnly: true,
  minScore: 14,
  maxLot: 0.03,
}

export function loadSemiAuto() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SEMI_AUTO }
    return { ...DEFAULT_SEMI_AUTO, ...raw }
  } catch {
    return { ...DEFAULT_SEMI_AUTO }
  }
}

export function saveSemiAuto(next) {
  const merged = { ...DEFAULT_SEMI_AUTO, ...next }
  try {
    localStorage.setItem(KEY, JSON.stringify(merged))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('alerte:semi-auto', { detail: merged }))
  return merged
}

/**
 * Armé dès que fiabilité OK. Kill-switch ON = pause seulement si tu l’as mis toi-même.
 */
export function isSemiAutoArmed(settings, reliability) {
  if (!settings) return false
  if (settings.killSwitch === true) return false
  if (!reliability?.ready) return false
  return true
}

const SKIP_KEY = 'alerte.semiAuto.skips.v1'
const SKIP_MAX = 40

export function loadSemiAutoSkips() {
  try {
    const raw = JSON.parse(localStorage.getItem(SKIP_KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

export function pushSemiAutoSkip({ reason, note } = {}) {
  const entry = {
    ts: new Date().toISOString(),
    reason: reason || 'unknown',
    note: note || '',
  }
  const next = [entry, ...loadSemiAutoSkips()].slice(0, SKIP_MAX)
  try {
    localStorage.setItem(SKIP_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('alerte:semi-auto-skips', { detail: next }))
  return next
}
