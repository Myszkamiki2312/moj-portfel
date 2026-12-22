import { afterEach, expect, it, vi } from 'vitest'
import { assetNews, searchSymbols } from './yahooSearch'

afterEach(() => vi.unstubAllGlobals())

it('offers only assets the app can open', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ quotes: [
    { symbol: 'PKN.WA', longname: 'Orlen S.A.', quoteType: 'EQUITY', exchDisp: 'WSE' },
    { symbol: 'BTC-USD', shortname: 'Bitcoin USD', quoteType: 'CRYPTOCURRENCY' },
    { symbol: 'NOTACOIN9-USD', shortname: 'Unknown', quoteType: 'CRYPTOCURRENCY' },
    { symbol: '^GSPC', shortname: 'S&P 500 INDEX', quoteType: 'INDEX' },
    { symbol: '^OTHER', shortname: 'Other index', quoteType: 'INDEX' },
    { symbol: 'AAPL270115C00300000', shortname: 'Option', quoteType: 'OPTION' },
  ] })))
  expect((await searchSymbols('x')).map(({ symbol, name, type }) => [symbol, name, type])).toEqual([
    ['PKN.WA', 'Orlen S.A.', 'stock'], ['BTC', 'Bitcoin', 'crypto'], ['^GSPC', 'S&P 500', 'stock'],
  ])
})

it('drops headlines that are not about the asset', async () => {
  const item = { publisher: 'Test', providerPublishTime: 1_797_966_720 }
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ news: [
    { ...item, uuid: '1', title: 'About Nvidia', link: 'https://example.com/1', relatedTickers: ['NVDA'] },
    { ...item, uuid: '2', title: 'General', link: 'https://example.com/2', relatedTickers: ['AMD'] },
    { ...item, uuid: '3', title: 'Bad link', link: 'javascript:alert(1)', relatedTickers: ['NVDA'] },
  ] })))
  expect((await assetNews('NVDA', 'stock')).map(news => news.title)).toEqual(['About Nvidia'])
})
