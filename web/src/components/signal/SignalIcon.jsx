import { Clock3, TrendingDown, TrendingUp } from 'lucide-react'

export default function SignalIcon({ action, className = 'size-5' }) {
  if (action === 'BUY') return <TrendingUp className={className} />
  if (action === 'SELL') return <TrendingDown className={className} />
  return <Clock3 className={className} />
}
