/** Helpers sizing / R:R côté front (approx EURUSD). */

export function toPips(from, to) {
  const a = Number(from)
  const b = Number(to)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return Math.round(Math.abs(b - a) * 10000 * 10) / 10
}

export function riskReward(entry, sl, tp) {
  const risk = toPips(entry, sl)
  const reward = toPips(entry, tp)
  if (!risk || !reward) return null
  return Math.round((reward / risk) * 100) / 100
}

/** Estimation risque $ : scale depuis le plan API si dispo, sinon ~10$/pip/lot. */
export function estimateRiskAmount({ entry, sl, volume, plan }) {
  const vol = Number(volume)
  if (!Number.isFinite(vol) || vol <= 0) return null

  if (plan?.loss_if_sl != null && Number(plan.lot) > 0) {
    return Math.round(Math.abs(Number(plan.loss_if_sl)) * (vol / Number(plan.lot)) * 100) / 100
  }
  if (plan?.risk_amount != null && Number(plan.lot) > 0) {
    return Math.round(Math.abs(Number(plan.risk_amount)) * (vol / Number(plan.lot)) * 100) / 100
  }

  const pips = toPips(entry, sl)
  if (pips == null) return null
  return Math.round(pips * 10 * vol * 100) / 100
}

export function confidenceLabel(score) {
  const s = Math.abs(Number(score) || 0)
  if (s >= 15) return { key: 'high', label: 'Très confiant', tone: 'text-success' }
  if (s >= 11) return { key: 'good', label: 'Confiant', tone: 'text-success' }
  if (s >= 8) return { key: 'ok', label: 'Acceptable', tone: 'text-warning' }
  return { key: 'low', label: 'Faible', tone: 'text-base-content/50' }
}

export function isConfidentSetup(analysis) {
  if (!analysis) return false
  const action = analysis.action
  if (action !== 'BUY' && action !== 'SELL') return false
  if (!analysis.plan_trade?.ordre_type) return false
  return Math.abs(Number(analysis.score) || 0) >= 11
}

/** Seuil Live serveur (défaut 14) — simulation OK en dessous, Live non. */
export function liveScoreMin(analysis) {
  const n = Number(analysis?.live_score_min)
  return Number.isFinite(n) && n > 0 ? n : 14
}

export function isLiveReady(analysis) {
  if (!analysis) return false
  if (analysis.live_ready === true) return true
  if (analysis.live_ready === false) return false
  const action = analysis.action
  if (action !== 'BUY' && action !== 'SELL') return false
  return Math.abs(Number(analysis.score) || 0) >= liveScoreMin(analysis)
}

export function clampLot(v, min = 0.01, max = 0.05, step = 0.01) {
  const n = Math.round(Number(v) / step) * step
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100))
}

/** Spread au-delà → alerte avant confirm (pips). */
export const SPREAD_WARN_PIPS = 2.0

export function isSpreadWide(spreadPips, limit = SPREAD_WARN_PIPS) {
  if (spreadPips == null || Number.isNaN(Number(spreadPips))) return false
  return Number(spreadPips) > limit
}
