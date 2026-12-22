import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NewsItem } from '@/types'
import { GET } from './route'

function rssItem(title: string, publishedAt: string, url = `https://news.example/${encodeURIComponent(title)}`) {
  return `<item><title>${title}</title><link>${url}</link><pubDate>${new Date(publishedAt).toUTCString()}</pubDate></item>`
}

function mockFeeds(feeds: Record<string, string[]>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const items = feeds[new URL(url).pathname] ?? []
    return new Response(`<rss><channel>${items.join('')}</channel></rss>`)
  }))
}

describe('GET /api/news', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_DEMO_MODE', 'false')
    vi.useFakeTimers({ now: new Date('2026-12-04T00:00:00Z'), toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('puts the newest Polish release first and English headlines last', async () => {
    const older = (prefix: string) => Array.from({ length: 12 }, (_, i) =>
      rssItem(`${prefix} ${i + 1}`, new Date(Date.UTC(2026, 11, 1, i)).toISOString())
    )
    mockFeeds({
      '/rss/waluty.xml': older('Bankier'),
      '/rss/gielda.xml': older('Giełda'),
      '/rss/wiadomosci_gospodarcze.xml': [rssItem('Najnowszy Money', '2026-12-02T10:00:00Z')],
      '/rss/2.0/headline': [rssItem('Newer English', '2026-12-03T10:00:00Z')],
    })

    const news: NewsItem[] = await (await GET()).json()
    expect(news).toHaveLength(26)
    expect(news[0].title).toBe('Najnowszy Money')
    // English stays available for the watchlist filter, but after every Polish item.
    expect(news[25].title).toBe('Newer English')
  })

  it('selects by recency before applying the limit within an unsorted feed', async () => {
    mockFeeds({
      '/rss/waluty.xml': [
        ...Array.from({ length: 12 }, (_, i) =>
          rssItem(`Bankier ${i + 1}`, new Date(Date.UTC(2026, 11, 1, i)).toISOString())
        ),
        rssItem('Najnowszy Bankier', '2026-12-02T09:00:00Z'),
      ],
    })

    const news: NewsItem[] = await (await GET()).json()
    expect(news).toHaveLength(12)
    expect(news[0].title).toBe('Najnowszy Bankier')
    expect(news.map(item => item.title)).not.toContain('Bankier 1')
  })

  it('prefers Polish duplicates and appends the remaining English headlines by recency', async () => {
    mockFeeds({
      '/rss/waluty.xml': [rssItem('Rynek dzisiaj', '2026-12-01T10:00:00Z', 'https://news.example/market?pl')],
      '/rss/2.0/headline': [
        rssItem('Older English', '2026-12-02T08:00:00Z'),
        rssItem('Market today', '2026-12-03T08:00:00Z', 'https://news.example/market?en'),
        rssItem('RYNEK DZISIAJ!', '2026-12-03T07:00:00Z'),
        rssItem('Newer English', '2026-12-02T09:00:00Z'),
      ],
    })

    const news: NewsItem[] = await (await GET()).json()
    expect(news.map(item => item.title)).toEqual(['Rynek dzisiaj', 'Newer English', 'Older English'])
  })

  it('drops headlines from a feed that stopped updating', async () => {
    mockFeeds({
      '/rss/gielda.xml': [rssItem('Świeża', '2026-12-03T10:00:00Z')],
      '/public/rss/RSSMarketsMain': [rssItem('Abandoned', '2025-01-27T10:00:00Z')],
    })
    const news: NewsItem[] = await (await GET()).json()
    expect(news.map(item => item.title)).toEqual(['Świeża'])
  })
})
