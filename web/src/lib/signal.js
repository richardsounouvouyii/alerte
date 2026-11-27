export function signalCardClass(action) {
  if (action === 'BUY') return 'border-success/45 bg-success/12 shadow-[0_0_0_1px_rgba(95,191,138,0.12)]'
  if (action === 'SELL') return 'border-error/45 bg-error/12 shadow-[0_0_0_1px_rgba(224,122,108,0.12)]'
  return 'border-warning/35 bg-warning/10'
}

export function badgeClass(action) {
  if (action === 'BUY') return 'badge-success'
  if (action === 'SELL') return 'badge-error'
  return 'badge-warning'
}

export function scoreBarTone(score) {
  if (score == null) return 'bg-base-content/30'
  if (score > 0) return 'bg-success'
  if (score < 0) return 'bg-error'
  return 'bg-warning'
}

