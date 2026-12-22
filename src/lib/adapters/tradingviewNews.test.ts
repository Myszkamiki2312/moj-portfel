import { afterEach, expect, it, vi } from 'vitest'
import { candidatesFor } from './tradingview'
import { tradingViewNews } from './tradingviewNews'

afterEach(() => vi.unstubAllGlobals())

const now = Math.floor(Date.now() / 1000)
function stub(answers: { pl?: unknown[]; en?: unknown[] }) {
  const fetchMock = vi.fn(async (input: string | URL) => {
    const url = new URL(String(input))
    if (url.hostname.startsWith('scanner')) return Response.json({ data: [{ s: 'NYSE:KO', d: ['KO'] }] })
    const items = answers[url.searchParams.get('lang') as 'pl' | 'en']
    return items ? Response.json({ items }) : new Response('', { status: 500 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

it('links to the publisher, or to TradingView for agency stories', async () => {
  stub({
    pl: [{ id: '1', title: 'Akcje LPP', source: 'FXMAG', published: now, link: 'https://example.com/lpp' }],
    en: [
      { id: '2', title: 'LPP hits record', source: 'Reuters', published: now, storyPath: '/news/reuters-lpp/' },
      { id: '3', title: 'Unsafe', published: now, link: 'javascript:alert(1)' },
      { id: '4', title: 'Too old', published: now - 400 * 86_400, link: 'https://example.com/old' },
    ],
  })
  const news = await tradingViewNews('LPP.WA', 'stock')
  expect(news.map(item => [item.title, item.url, item.language])).toEqual([
    ['Akcje LPP', 'https://example.com/lpp', undefined],
    ['LPP hits record', 'https://pl.tradingview.com/news/reuters-lpp/', 'en'],
  ])
})

it('asks about the exchange where the company is listed', async () => {
  const fetchMock = stub({ pl: [], en: [] })
  await tradingViewNews('KO', 'stock')
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('symbol=NYSE%3AKO'))).toBe(true)
})

it('keeps one language when the other fails, and reports a full outage', async () => {
  stub({ pl: [{ title: 'Jest', published: now, link: 'https://example.com/a' }] })
  expect(await tradingViewNews('LPP.WA', 'stock')).toHaveLength(1)
  stub({})
  await expect(tradingViewNews('LPP.WA', 'stock')).rejects.toThrow('unavailable')
})

it.each([
  ['VOLV-B.ST', 'OMXSTO:VOLV_B'], ['0700.HK', 'HKEX:700'], ['RCI-B.TO', 'TSX:RCI.B'], ['7203.T', 'TSE:7203'], ['BT-A.L', 'LSE:BT.A'],
])('knows %s as %s', (symbol, ticker) => {
  expect(candidatesFor(symbol, 'stock')).toEqual([ticker])
})
