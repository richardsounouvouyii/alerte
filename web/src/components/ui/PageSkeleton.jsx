/** Skeleton générique Positions / Journal. */
export default function PageSkeleton({ cards = 3 }) {
  return (
    <div className="space-y-3" aria-hidden>
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="skeleton h-3 w-16" />
            <div className="skeleton h-8 w-36" />
            <div className="skeleton h-3 w-44" />
          </div>
          <div className="space-y-2 text-right">
            <div className="skeleton ml-auto h-3 w-14" />
            <div className="skeleton ml-auto h-8 w-20" />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-base-300/50 p-2.5">
              <div className="skeleton h-2.5 w-8" />
              <div className="skeleton mt-2 h-4 w-14" />
            </div>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        <div className="skeleton h-7 w-14 rounded-lg" />
        <div className="skeleton h-7 w-14 rounded-lg" />
        <div className="skeleton h-7 w-14 rounded-lg" />
      </div>

      {Array.from({ length: cards }).map((_, i) => (
        <div key={i} className="rounded-2xl border border-base-300 bg-base-200/50 p-4">
          <div className="flex items-center justify-between">
            <div className="skeleton h-6 w-16 rounded-full" />
            <div className="skeleton h-4 w-20" />
          </div>
          <div className="skeleton mt-3 h-5 w-28" />
          <div className="skeleton mt-2 h-3 w-full" />
          <div className="skeleton mt-1.5 h-3 w-2/3" />
        </div>
      ))}
    </div>
  )
}
