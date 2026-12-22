const BAR = 'h-3 animate-pulse rounded bg-hover'

export function SkeletonNewsItem() {
  return (
    <div className="flex flex-col gap-2 border-t border-line px-4 py-3">
      <div className={`${BAR} w-1/4`} />
      <div className={`${BAR} w-3/4`} />
    </div>
  )
}

export function SkeletonBlock({ rows = 6 }: { rows?: number }) {
  return (
    <div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center justify-between border-t border-line px-4 py-4">
          <div className={`${BAR} w-1/3`} />
          <div className={`${BAR} w-1/5`} />
        </div>
      ))}
    </div>
  )
}
