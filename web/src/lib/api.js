const API = ''
const TOKEN_KEY = 'alerte.apiToken.v1'

export function getApiToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setApiToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

export class ApiError extends Error {
  constructor(message, { status = 0, detail = '' } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail || message
  }
}

/** Toast Live lisible selon statut / détail serveur. */
export function formatLiveError(err) {
  const status = err?.status
  const raw = String(err?.detail || err?.message || 'Action Live impossible')
  const lower = raw.toLowerCase()

  if (status === 403 || lower.includes('mot de passe live') || lower.includes('invalide')) {
    return {
      message: 'Mot de passe Live invalide — vérifie Compte',
      tone: 'error',
    }
  }
  if (status === 429 || lower.includes('cooldown') || lower.includes('rate-limit')) {
    return {
      message: raw.includes('Cooldown') ? raw : `Rate-limit Live — ${raw}`,
      tone: 'error',
    }
  }
  if (
    status === 400 &&
    (lower.includes('lot') || lower.includes('plafond') || lower.includes('volume'))
  ) {
    return {
      message: raw.includes('Lot') || raw.includes('lot') ? raw : `Lot refusé — ${raw}`,
      tone: 'error',
    }
  }
  if (status === 401) {
    return { message: 'Session expirée — reconnecte-toi', tone: 'error' }
  }
  return { message: raw, tone: 'error' }
}

function authHeaders(extra = {}) {
  const token = getApiToken()
  const headers = { ...extra }
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

async function parseError(res) {
  const text = await res.text()
  try {
    const j = JSON.parse(text)
    if (j?.detail) {
      if (typeof j.detail === 'string') return j.detail
      if (Array.isArray(j.detail)) return j.detail.map((d) => d.msg || d).join(', ')
    }
  } catch {
    /* plain text */
  }
  return text || `HTTP ${res.status}`
}

function maybeAuthRedirect(res) {
  if (res.status === 401) {
    setApiToken('')
    try {
      window.dispatchEvent(new CustomEvent('alerte:auth-lost'))
    } catch {
      /* ignore */
    }
  }
}

async function throwApiError(res) {
  const detail = await parseError(res)
  maybeAuthRedirect(res)
  throw new ApiError(detail, { status: res.status, detail })
}

export async function getJson(path) {
  const res = await fetch(`${API}${path}`, { headers: authHeaders() })
  if (!res.ok) await throwApiError(res)
  return res.json()
}

export async function postJson(path, body = {}) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res)
  return res.json()
}
