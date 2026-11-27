import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Activity,
  Beaker,
  BookOpen,
  CandlestickChart,
  CircleHelp,
  ClipboardList,
  FlaskConical,
  Handshake,
  Moon,
  Sun,
  UserRound,
  X,
} from 'lucide-react'
import HelpSheet from '../components/ui/HelpSheet'
import { LAB_EVENT, countUnjudged } from '../lib/suggestionsStore'
import { useMarket } from '../context/MarketContext'
import { useTheme } from '../context/ThemeContext'

const links = [
  { to: '/signal', label: 'Signal', icon: CandlestickChart },
  { to: '/positions', label: 'Positions', icon: Activity },
  { to: '/trade', label: 'Trade', icon: Handshake },
  { to: '/journal', label: 'Journal', icon: BookOpen },
  { to: '/labo', label: 'Labo', icon: Beaker, badgeKey: 'labo' },
  { to: '/bilan', label: 'Bilan', icon: ClipboardList, badgeKey: 'bilan' },
  { to: '/backtest', label: 'Backtest', icon: FlaskConical },
  { to: '/compte', label: 'Compte', icon: UserRound },
]

export default function SideDrawer({ open, onClose }) {
  const { isDark, toggleTheme } = useTheme()
  const { suggestion } = useMarket()
  const [bilanPending, setBilanPending] = useState(() => countUnjudged())
  const [helpOpen, setHelpOpen] = useState(false)
  const labLive = Boolean(suggestion?.active)

  useEffect(() => {
    const sync = () => setBilanPending(countUnjudged())
    sync()
    window.addEventListener(LAB_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(LAB_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [open])

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-black/50 transition ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        onClick={onClose}
      />
      <aside
        aria-hidden={!open}
        className={`fixed inset-y-0 left-0 z-50 flex w-[78%] max-w-xs flex-col border-r border-base-300 bg-base-100 p-4 transition-transform duration-300 ${
          open ? 'translate-x-0' : 'pointer-events-none -translate-x-full'
        }`}
      >
        <div className="mb-6 flex items-center justify-between">
          <div>
            <p className="text-xl font-extrabold text-primary">Alerte</p>
            <p className="text-xs text-base-content/45">Menu</p>
          </div>
          <button type="button" className="btn btn-ghost btn-square btn-sm" onClick={onClose} aria-label="Fermer">
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex flex-col gap-1">
          {links.map(({ to, label, icon: Icon, badgeKey }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${
                  isActive
                    ? 'bg-primary/15 font-medium text-primary'
                    : 'text-base-content/70 hover:bg-base-200'
                }`
              }
            >
              <Icon className="size-4" />
              <span className="flex-1">{label}</span>
              {badgeKey === 'labo' && labLive ? (
                <span className="badge badge-success badge-sm gap-1">
                  <span className="size-1.5 animate-pulse rounded-full bg-success-content" />
                  live
                </span>
              ) : null}
              {badgeKey === 'bilan' && bilanPending > 0 ? (
                <span className="badge badge-primary badge-sm tabular-nums">{bilanPending}</span>
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto space-y-1 border-t border-base-300 pt-4">
          <button
            type="button"
            className="flex w-full items-center justify-between rounded-xl px-3 py-3 text-sm text-base-content/80 hover:bg-base-200"
            onClick={toggleTheme}
          >
            <span className="flex items-center gap-3">
              {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              {isDark ? 'Mode clair' : 'Mode sombre'}
            </span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              checked={!isDark}
              readOnly
            />
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm text-base-content/80 hover:bg-base-200"
            onClick={() => {
              onClose()
              setHelpOpen(true)
            }}
          >
            <CircleHelp className="size-4" />
            Aide
          </button>
        </div>
      </aside>

      <HelpSheet open={helpOpen} onClose={() => setHelpOpen(false)} />
    </>
  )
}
