import { NavLink } from 'react-router-dom'
import { Activity, BookOpen, CandlestickChart, Handshake } from 'lucide-react'

const items = [
  { to: '/signal', label: 'Signal', icon: CandlestickChart },
  { to: '/positions', label: 'Positions', icon: Activity },
  { to: '/trade', label: 'Trade', icon: Handshake },
  { to: '/journal', label: 'Journal', icon: BookOpen },
]

export default function BottomNav() {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-base-300/80 bg-base-100/92 backdrop-blur-md">
      <div className="mx-auto grid max-w-lg grid-cols-4 px-1 pb-[max(0.4rem,env(safe-area-inset-bottom))] pt-1.5">
        {items.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] transition ${
                isActive
                  ? 'bg-primary/20 font-semibold text-primary'
                  : 'text-base-content/45 hover:text-base-content/70'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon className={`size-4 ${isActive ? 'stroke-[2.5]' : ''}`} />
                <span>{label}</span>
                <span
                  className={`mt-0.5 h-0.5 w-4 rounded-full transition ${
                    isActive ? 'bg-primary' : 'bg-transparent'
                  }`}
                />
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
