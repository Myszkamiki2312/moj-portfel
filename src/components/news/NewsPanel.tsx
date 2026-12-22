'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { NewsItem } from '@/types'
import TerminalCard from '@/components/ui/TerminalCard'
import { formatRelativeTime } from '@/lib/utils/formatters'
import { newsMatchesAsset } from '@/lib/utils/newsMatch'
import { useStore } from '@/lib/store/useStore'
import { SkeletonNewsItem } from '@/components/ui/Skeleton'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const CATEGORY_COLORS: Record<string, string> = {
  makro: 'text-[#ffaa00] border-[#ffaa00]',
  krypto: 'text-[#00cccc] border-[#00cccc]',
  wyniki: 'text-[#0099ff] border-[#0099ff]',
  tech: 'text-[#00ff41] border-[#00ff41]',
  default: 'text-terminal-dim border-[#444]',
}

export default function NewsPanel() {
  const { data: news = [], isLoading, error } = useSWR<NewsItem[]>('/api/news', fetcher, {
    refreshInterval: 300000,
    revalidateOnFocus: false,
  })

  const watchlist = useStore(state => state.watchlist)
  const [onlyWatched, setOnlyWatched] = useState(false)
  const visible = onlyWatched ? news.filter(item => watchlist.some(entry => newsMatchesAsset(item, entry))) : news

  return (
    <TerminalCard
      title="Wiadomości"
      badge={news.some(item => item.source.includes('(DEMO)')) ? 'DEMO' : 'RSS'}
      badgeColor={news.some(item => item.source.includes('(DEMO)')) ? 'muted' : 'amber'}
      className="h-full"
      action={
        <div className="flex gap-px" role="group" aria-label="Filtr wiadomości">
          {[false, true].map(watched => (
            <button
              key={String(watched)}
              type="button"
              onClick={() => setOnlyWatched(watched)}
              aria-pressed={onlyWatched === watched}
              title={watched ? 'Tylko aktywa z watchlisty' : 'Wszystkie wiadomości'}
              className={clsx('px-2 py-px text-[9px] border transition-colors',
                onlyWatched === watched ? 'border-[#ffaa00] text-[#ffaa00]' : 'border-[#1c1c1c] text-terminal-dim hover:text-terminal-text'
              )}
            >
              {watched ? 'MOJE' : 'WSZ.'}
            </button>
          ))}
        </div>
      }
    >
      {isLoading && !news.length ? (
        <div className="flex flex-col">
          {Array.from({ length: 7 }).map((_, i) => <SkeletonNewsItem key={i} />)}
        </div>
      ) : error ? (
        <div className="p-3 text-[#ff0040] text-[10px]">⚠ Nie udało się pobrać wiadomości.</div>
      ) : (
        <div className="flex flex-col divide-y divide-[#1c1c1c] overflow-auto">
          {visible.map(item => (
            <NewsEntry key={item.id} item={item} />
          ))}
          {!visible.length && (
            <div className="p-3 text-terminal-dim text-xs">{onlyWatched && news.length ? 'Brak wiadomości o aktywach z watchlisty.' : 'Brak dostępnych wiadomości.'}</div>
          )}
        </div>
      )}
    </TerminalCard>
  )
}

function NewsEntry({ item }: { item: NewsItem }) {
  const colorClass = item.category
    ? CATEGORY_COLORS[item.category] ?? CATEGORY_COLORS.default
    : CATEGORY_COLORS.default

  return (
    <a
      href={item.url !== '#' ? item.url : undefined}
      target={item.url !== '#' ? '_blank' : undefined}
      rel={item.url !== '#' ? 'noopener noreferrer' : undefined}
      className={`block px-3 py-2 hover:bg-[#111] transition-colors group ${item.url !== '#' ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <p className="text-[11px] text-[#c8c8c8] leading-snug group-hover:text-[#00ff41] transition-colors line-clamp-2">
          {item.title}
        </p>
        {item.category && (
          <span className={clsx('border px-1 py-0.5 text-[9px] font-bold shrink-0 uppercase', colorClass)}>
            {item.category}
          </span>
        )}
      </div>
      {item.summary && (
        <p className="text-[10px] text-terminal-dim line-clamp-1 mb-1">{item.summary}</p>
      )}
      <div className="flex items-center gap-2 text-[9px] text-terminal-dim">
        <span className="text-[#ffaa00]">{item.source}</span>
        <span>·</span>
        <span>{formatRelativeTime(item.publishedAt)}</span>
      </div>
    </a>
  )
}
