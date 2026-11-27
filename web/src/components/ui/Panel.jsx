export default function Panel({ title, icon, children }) {
  return (
    <div className="rounded-2xl border border-base-300/80 bg-base-200/80 p-4">
      {title ? (
        <div className="mb-3 flex items-center gap-2 text-base font-semibold">
          {icon}
          {title}
        </div>
      ) : null}
      {children}
    </div>
  )
}
