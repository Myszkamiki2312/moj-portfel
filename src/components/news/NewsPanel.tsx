'use client'
import { useState } from 'react'
import useSWR from 'swr'
import type { NewsItem } from '@/types'
import Card from '@/components/ui/Card'
import Chips from '@/components/ui/Chips'
import { useAssetNews } from '@/lib/hooks/useAssetNews'
import { useSelectedAsset } from '@/lib/hooks/useSelectedAsset'
import { fetcher } from '@/lib/utils/fetcher'
import { formatRelativeTime } from '@/lib/utils/formatters'
import { plainName } from '@/lib/utils/companyName'
import { mergeNews, nameKeyword, newsMatchesAsset } from '@/lib/utils/newsMatch'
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
  const [filter, setFilter] = useState<'all' | 'watched' | 'asset'>('all')
  const [limit, setLimit] = useState(PAGE_SIZE)

  const followed = filter === 'all' ? [] : filter === 'asset' ? [asset] : watchlist
  const { data: followedNews = [], isLoading: followedLoading, error: followedError } = useAssetNews(followed)
  const visible = filter === 'all' ? news
    : mergeNews(news.filter(item => followed.some(entry => newsMatchesAsset(item, entry))), ...followedNews)
  const loading = filter === 'all' ? isLoading : followedLoading
  const failed = filter === 'all' ? error : followedError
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
      {loading && !visible.length ? (
        Array.from({ length: 5 }, (_, i) => <SkeletonNewsItem key={i} />)
      ) : failed && !visible.length ? (
        <p className="p-4 text-down">Nie udało się pobrać wiadomości.</p>
      ) : (
        <>
          <ul className="divide-y divide-line">
            {visible.slice(0, limit).map(item => <NewsEntry key={item.id} item={item} />)}
          </ul>
          {!visible.length && (
            <p className="p-4 text-muted">{filter === 'all' ? 'Brak dostępnych wiadomości.' : filter === 'asset' ? `Brak wiadomości dla ${asset.symbol} z ostatniego roku.` : 'Brak wiadomości o obserwowanych aktywach.'}</p>
          )}
          {visible.length > limit && (
            <div className="border-t border-line p-3 text-center">
              <button type="button" className="btn" onClick={() => setLimit(limit + PAGE_SIZE)}>Pokaż więcej</button>
            </div>
          )}
        </>
      )}
      {filter === 'asset' && (
        <p className="border-t border-line px-4 py-3 text-xs">
          <a href={`https://news.google.com/search?q=${encodeURIComponent(plainName(asset.name) || asset.symbol)}&hl=pl&gl=PL&ceid=PL:pl`} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Szukaj więcej w Google News ↗</a>
        </p>
      )}
    </Card>
  )
}

function NewsEntry({ item }: { item: NewsItem }) {
  const content = (
    <>
      <span className="text-xs text-muted">{item.source} · {formatRelativeTime(item.publishedAt)}{item.language === 'en' && ' · po angielsku'}</span>
      <span lang={item.language} className="mt-1 block font-medium leading-snug group-hover:text-accent">{item.title}</span>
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
