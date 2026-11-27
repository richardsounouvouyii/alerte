import { useEffect, useState } from 'react'
import { Outlet } from 'react-router-dom'
import { CircleAlert } from 'lucide-react'
import AccountSummary from '../components/account/AccountSummary'
import InstallBanner from '../components/pwa/InstallBanner'
import OfflineBanner from '../components/pwa/OfflineBanner'
import { LAB_EVENT, countUnjudged } from '../lib/suggestionsStore'
import useProximityAlerts from '../hooks/useProximityAlerts'
import useSemiAuto from '../hooks/useSemiAuto'
import { useMarket } from '../context/MarketContext'
import BottomNav from './BottomNav'
import SideDrawer from './SideDrawer'
import TopBar from './TopBar'

export default function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [bilanPending, setBilanPending] = useState(() => countUnjudged())
  const {
    account,
    positions,
    error,
    online,
    updatedAt,
    openCount,
    floatPnl,
    suggestion,
  } = useMarket()

  // Semi-auto global : s’arme seul dès fiabilité OK (sauf pause kill-switch)
  useSemiAuto()

  const labLive = Boolean(suggestion?.active)
  const openList = openCount > 0 ? positions?.positions || [] : []
  useProximityAlerts(openList)

  useEffect(() => {
    const sync = () => setBilanPending(countUnjudged())
    sync()
    window.addEventListener(LAB_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(LAB_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-lg flex-col pb-24">
      <div className="sticky top-0 z-30 border-b border-base-300/60 bg-base-100/92 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-md">
        <TopBar
          online={online}
          labLive={labLive}
          bilanPending={bilanPending}
          openCount={openCount}
          floatPnl={floatPnl}
          onOpenMenu={() => setMenuOpen(true)}
        />
        <div className="mt-2">
          <AccountSummary
            account={account}
            positions={positions}
            updatedAt={updatedAt}
            openCount={openCount}
            floatPnl={floatPnl}
            compact
          />
        </div>
      </div>

      <SideDrawer open={menuOpen} onClose={() => setMenuOpen(false)} />

      <div className="flex flex-1 flex-col px-4 pt-4">
        <OfflineBanner show={!online} />
        <InstallBanner />

        {error && online ? (
          <div role="alert" className="alert alert-error mb-3 text-sm">
            <CircleAlert className="size-4 shrink-0" />
            <span className="break-all">{error}</span>
          </div>
        ) : null}

        <main className="flex-1">
          <Outlet />
        </main>
      </div>

      <BottomNav />
    </div>
  )
}
