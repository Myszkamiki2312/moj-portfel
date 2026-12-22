'use client'
import { useState } from 'react'
import useSWR from 'swr'
import type { NewsItem } from '@/types'
import Card from '@/components/ui/Card'
import Chips from '@/components/ui/Chips'
import { useAssetDetails } from '@/lib/hooks/useAssetDetails'
import { useSelectedAsset } from '@/lib/hooks/useSelectedAsset'
import { fetcher } from '@/lib/utils/fetcher'
import { formatRelativeTime } from '@/lib/utils/formatters'
import { nameKeyword, newsMatchesAsset } from '@/lib/utils/newsMatch'
import { useStore } from '@/lib/store/useStore'
import { SkeletonNewsItem } from '@/components/ui/Skeleton'

const PAGE_SIZE = 8

export default function NewsPanel() {
  const { data: news = [], isLoading, error } = useSWR<NewsItem[]>('/api/news', fetcher, {
    refreshInterval: 300000,
    revalidateOnFocus: false,
  })

  const watchlist = useStore(state => state.watchlist)
  const asset = useSelectedAsset()
  const { data: details } = useAssetDetails(asset.symbol, asset.type)
  const [filter, setFilter] = useState<'all' | 'watched' | 'asset'>('all')
  const [limit, setLimit] = useState(PAGE_SIZE)

  const visible = filter === 'all' ? news
    : filter === 'watched' ? news.filter(item => watchlist.some(entry => newsMatchesAsset(item, entry)))
      : [...new Map([...(details?.news ?? []), ...news.filter(item => newsMatchesAsset(item, asset))].map(item => [item.title, item])).values()]
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  const options = [
    { id: 'all', label: 'Wszystkie' }, { id: 'asset', label: nameKeyword(asset.name) }, { id: 'watched', label: 'Obserwowane' },
  ] as const

  return (
    <Card
      title="Wiadomości"
      badge={news.some(item => item.source.includes('(DEMO)')) ? 'Dane demo' : undefined}
      badgeColor="amber"
      action={<Chips label="Filtr wiadomości" options={options} value={filter} onChange={id => { setFilter(id); setLimit(PAGE_SIZE) }} />}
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
            <p className="p-4 text-muted">{filter === 'all' ? 'Brak dostępnych wiadomości.' : filter === 'asset' ? `Brak wiadomości o: ${asset.name}.` : 'Brak wiadomości o obserwowanych aktywach.'}</p>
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
