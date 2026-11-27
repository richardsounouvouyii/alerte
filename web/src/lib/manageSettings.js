const KEY = 'alerte.manage.v1'

export const DEFAULT_MANAGE = {
  /** Scan auto des ajustements (dry-run) quand positions ouvertes */
  autoScan: true,
  /** Appliquer réellement sur MT5 (danger) — off par défaut */
  autoLive: false,
  applyAdverse: true,
  applyTpExtend: true,
  /** Fermer ~50% du volume à mi-chemin du TP */
  applyPartial: true,
  useSignal: true,
  /** Annuler les LIMIT périmés (seulement si Auto Live ON) — off par défaut */
  cancelStaleLimits: false,
  intervalMs: 20_000,
}

export function loadManageSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_MANAGE }
    return { ...DEFAULT_MANAGE, ...raw }
  } catch {
    return { ...DEFAULT_MANAGE }
  }
}

export function saveManageSettings(next) {
  const merged = { ...DEFAULT_MANAGE, ...next }
  try {
    localStorage.setItem(KEY, JSON.stringify(merged))
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new CustomEvent('alerte:manage-settings', { detail: merged }))
  return merged
}
