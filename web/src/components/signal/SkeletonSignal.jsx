export default function SkeletonSignal() {
  return (
    <div className="space-y-3" aria-hidden>
      {/* Hero */}
      <div className="rounded-3xl border border-base-300 bg-base-200/60 p-4">
        <div className="flex items-start justify-between">
          <div className="space-y-2">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-8 w-28" />
          </div>
          <div className="skeleton h-7 w-16 rounded-full" />
        </div>
        <div className="skeleton mt-5 h-10 w-24" />
        <div className="skeleton mt-4 h-2.5 w-full rounded-full" />
        <div className="mt-3 flex gap-2">
          <div className="skeleton h-7 w-20 rounded-lg" />
          <div className="skeleton h-7 w-20 rounded-lg" />
          <div className="skeleton h-7 w-20 rounded-lg" />
        </div>
        <div className="skeleton mt-4 h-14 w-full rounded-xl" />
      </div>

      {/* Plan */}
      <div className="rounded-2xl border border-base-300 bg-base-200/60 p-4">
        <div className="skeleton mb-3 h-4 w-28" />
        <div className="grid grid-cols-2 gap-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-base-300/50 p-3">
              <div className="skeleton h-2.5 w-10" />
              <div className="skeleton mt-2 h-4 w-16" />
            </div>
          ))}
        </div>
      </div>

      {/* Timeframes */}
      <div className="rounded-2xl border border-base-300 bg-base-200/60 p-4">
        <div className="skeleton mb-3 h-4 w-24" />
        <div className="grid grid-cols-3 gap-2">
          {['H1', 'M15', 'M5'].map((tf) => (
            <div key={tf} className="rounded-xl border border-base-300/50 p-2.5">
              <div className="skeleton h-2.5 w-8" />
              <div className="skeleton mt-2 h-4 w-14" />
              <div className="skeleton mt-2 h-2.5 w-10" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
