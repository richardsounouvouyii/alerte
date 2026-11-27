import { buildMissedLesson, computeLabStats } from './labLessons'

const KEY = 'alerte.missedSuggestions.v1'
const MAX = 40
export const LAB_EVENT = 'alerte:lab-updated'

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function save(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX)))
  } catch {
    /* quota */
  }
  notifyLabUpdated()
}

export function notifyLabUpdated() {
  try {
    window.dispatchEvent(new CustomEvent(LAB_EVENT))
  } catch {
    /* ignore */
  }
}

export function fingerprintSuggestion(s) {
  if (!s?.ticket && !s?.plan_trade) return null
  const t = s.ticket || {
    ordre_type: s.plan_trade?.ordre_type,
    price: s.plan_trade?.ordre_prix,
    sl: s.plan_trade?.ordre_sl,
    tp: s.plan_trade?.ordre_tp,
  }
  return [
    s.action,
    t.ordre_type,
    Number(t.price)?.toFixed(5),
    Number(t.sl)?.toFixed(5),
    Number(t.tp)?.toFixed(5),
  ].join('|')
}

export function listSuggestions() {
  return load()
}

export function getLabStats() {
  return computeLabStats(load())
}

/** Non jugés = pas encore win/loss paper. */
export function countUnjudged() {
  return getLabStats().unjudged
}

export function upsertMissed(suggestion, { status = 'missed' } = {}) {
  if (!suggestion?.active && !suggestion?.ticket) return null
  const fp = fingerprintSuggestion(suggestion)
  if (!fp) return null
  const items = load()
  if (items.some((x) => x.fingerprint === fp)) return items.find((x) => x.fingerprint === fp)

  const ticket = suggestion.ticket
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fingerprint: fp,
    status,
    createdAt: suggestion.timestamp_utc || new Date().toISOString(),
    action: suggestion.action,
    score: suggestion.score,
    symbole: suggestion.symbole,
    summary: suggestion.summary,
    volume: ticket?.volume,
    price: ticket?.price,
    sl: ticket?.sl,
    tp: ticket?.tp,
    ordre_type: ticket?.ordre_type,
    risk_amount: ticket?.risk_amount,
    currency: ticket?.currency || suggestion.currency,
    balance_at: suggestion.balance,
    evaluation: null,
    lesson: null,
  }
  const next = [entry, ...items].slice(0, MAX)
  save(next)
  return entry
}

export function markTaken(fingerprint) {
  const items = load().map((x) =>
    x.fingerprint === fingerprint ? { ...x, status: 'taken' } : x,
  )
  save(items)
  return items
}

export function saveEvaluation(id, evaluation) {
  const items = load().map((x) => {
    if (x.id !== id) return x
    const lesson = buildMissedLesson(x, evaluation)
    const closed = evaluation?.status === 'win' || evaluation?.status === 'loss'
    return {
      ...x,
      status: closed ? 'evaluated' : x.status === 'taken' ? 'taken' : 'missed',
      evaluation: { ...evaluation, at: new Date().toISOString() },
      lesson,
    }
  })
  save(items)
  return items
}

export function clearSuggestions() {
  save([])
}
