import { clsx } from 'clsx'

export default function ChangePill({ percent, className }: { percent: number | undefined; className?: string }) {
  if (percent === undefined || !Number.isFinite(percent)) return <span className="text-muted">—</span>
  const up = percent >= 0
  return (
    <span className={clsx('num inline-block whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium', up ? 'bg-up-soft text-up' : 'bg-down-soft text-down', className)}>
      <span aria-hidden="true">{up ? '↑' : '↓'}</span> {up ? '+' : '−'}{Math.abs(percent).toFixed(2)}%
    </span>
  )
}
