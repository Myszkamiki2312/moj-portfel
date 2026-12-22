import type { ReactNode } from 'react'
import { clsx } from 'clsx'

const BADGE_COLORS = {
  green: 'text-up',
  red: 'text-down',
  amber: 'text-warn',
  accent: 'text-accent',
  muted: 'text-muted',
}

interface CardProps {
  title: string
  children: ReactNode
  badge?: string
  badgeColor?: keyof typeof BADGE_COLORS
  action?: ReactNode
}

export default function Card({ title, children, badge, badgeColor = 'muted', action }: CardProps) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-page">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-4">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-medium">{title}</h2>
          {badge && <span className={clsx('text-xs', BADGE_COLORS[badgeColor])}>{badge}</span>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}
