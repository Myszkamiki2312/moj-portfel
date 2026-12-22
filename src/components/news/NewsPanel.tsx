'use client'
import { useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import type { NewsItem } from '@/types'
import Card from '@/components/ui/Card'
import { formatRelativeTime } from '@/lib/utils/formatters'
import { newsMatchesAsset } from '@/lib/utils/newsMatch'
import { useStore } from '@/lib/store/useStore'
import { SkeletonNewsItem } from '@/components/ui/Skeleton'

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

const PAGE_SIZE = 8

export default function NewsPanel() {
  const { data: news = [], isLoading, error } = useSWR<NewsItem[]>('/api/news', fetcher, {
    refreshInterval: 300000,
    revalidateOnFocus: false,
  })

  const watchlist = useStore(state => state.watchlist)
  const [onlyWatched, setOnlyWatched] = useState(false)
  const [limit, setLimit] = useState(PAGE_SIZE)
  const visible = onlyWatched ? news.filter(item => watchlist.some(entry => newsMatchesAsset(item, entry))) : news

  return (
    <Card
      title="Wiadomości"
      badge={news.some(item => item.source.includes('(DEMO)')) ? 'Dane demo' : undefined}
      badgeColor="amber"
      action={
        <div className="flex gap-1" role="group" aria-label="Filtr wiadomości">
          {[false, true].map(watched => (
            <button
              key={String(watched)}
              type="button"
              onClick={() => { setOnlyWatched(watched); setLimit(PAGE_SIZE) }}
              aria-pressed={onlyWatched === watched}
              className={clsx('chip', onlyWatched === watched && 'chip-on')}
            >
              {watched ? 'Obserwowane' : 'Wszystkie'}
            </button>
          ))}
        </div>
      }
    >
      {isLoading && !news.length ? (
        Array.from({ length: 5 }, (_, i) => <SkeletonNewsItem key={i} />)
      ) : error && !news.length ? (
        <p className="p-4 text-down">Nie udało się pobrać wiadomości.</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {visible.slice(0, limit).map(item => <NewsEntry key={item.id} item={item} />)}
          </ul>
          {!visible.length && (
            <p className="p-4 text-muted">{onlyWatched && news.length ? 'Brak wiadomości o obserwowanych aktywach.' : 'Brak dostępnych wiadomości.'}</p>
          )}
          {visible.length > limit && (
            <div className="border-t border-line p-3 text-center">
              <button type="button" className="btn" onClick={() => setLimit(limit + PAGE_SIZE)}>Pokaż więcej</button>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

function NewsEntry({ item }: { item: NewsItem }) {
  const content = (
    <>
      <span className="text-xs text-muted">{item.source} · {formatRelativeTime(item.publishedAt)}</span>
      <span className="mt-1 block font-medium leading-snug group-hover:text-accent">{item.title}</span>
      {item.summary && <span className="mt-1 line-clamp-1 text-xs text-muted">{item.summary}</span>}
    </>
  )
  return (
    <li>
      {item.url === '#'
        ? <div className="px-4 py-3">{content}</div>
        : <a href={item.url} target="_blank" rel="noopener noreferrer" className="group block px-4 py-3 transition-colors hover:bg-hover">{content}</a>}
    </li>
  )
}
