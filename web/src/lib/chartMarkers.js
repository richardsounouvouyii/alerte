function tfMinutes(tf) {
  if (tf === 'H1') return 60
  if (tf === 'M15') return 15
  return 5
}

function parseTs(value) {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.getTime()
}

function bucketTime(ms, minutes) {
  const step = minutes * 60_000
  return Math.floor(ms / step) * step
}

/** Attache les signaux BUY/SELL du journal aux bougies les plus proches. */
export function attachSignalMarkers(candles, journalRecent = [], tf = 'M5') {
  const buySell = (journalRecent || []).filter(
    (r) => r.signal === 'BUY' || r.signal === 'SELL',
  )
  if (!candles?.length) return []

  const minutes = tfMinutes(tf)
  const byBucket = new Map()
  for (const r of buySell) {
    const ts = parseTs(r.timestamp_utc)
    if (ts == null) continue
    const key = bucketTime(ts, minutes)
    const prev = byBucket.get(key)
    if (!prev || parseTs(prev.timestamp_utc) < ts) byBucket.set(key, r)
  }

  return candles.map((c) => {
    const ts = parseTs(c.time)
    const key = ts == null ? null : bucketTime(ts, minutes)
    const hit = key != null ? byBucket.get(key) : null
    return {
      ...c,
      price: c.close,
      marker: hit?.signal || null,
      markerScore: hit?.score ?? null,
      markerId: hit?.id ?? null,
    }
  })
}
