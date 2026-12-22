'use client'
import { clsx } from 'clsx'
import { useStore, type Section } from '@/lib/store/useStore'

const SECTIONS: { id: Section; label: string; icon: string }[] = [
  { id: 'market', label: 'Rynek', icon: 'M4 17l5-6 4 3 7-9' },
  { id: 'portfolio', label: 'Portfel', icon: 'M4 8h16v11H4zM9 8V5h6v3' },
  { id: 'news', label: 'Wiadomości', icon: 'M5 5h14v14H5zM8 9h8M8 12h8M8 15h5' },
]

/** Bottom navigation for phones and tablets. */
export default function SectionTabs() {
  const { section, openSection } = useStore()
  return (
    <nav aria-label="Sekcje" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-page pb-[env(safe-area-inset-bottom)] lg:hidden">
      {SECTIONS.map(({ id, label, icon }) => (
        <button
          key={id} type="button" aria-current={section === id ? 'page' : undefined} onClick={() => openSection(id)}
          className={clsx('flex flex-1 flex-col items-center gap-0.5 py-2 text-xs', section === id ? 'font-medium text-accent' : 'text-muted')}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg>
          {label}
        </button>
      ))}
    </nav>
  )
}
