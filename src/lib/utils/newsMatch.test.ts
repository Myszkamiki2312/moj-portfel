import { expect, it } from 'vitest'
import { newsMatchesAsset } from './newsMatch'

const headline = (title: string) => ({ id: title, title, summary: '', url: '#', source: 'test', publishedAt: '' })

it.each([
  ['Akcje Tesli mocno w dół', { symbol: 'TSLA', name: 'Tesla Inc.' }, true],
  ['Przemyt czipów Nvidii do Chin', { symbol: 'NVDA', name: 'NVIDIA Corp.' }, true],
  ['XRP rallies after ruling', { symbol: 'XRP', name: 'XRP' }, true],
  ['PKN: komunikat spółki', { symbol: 'PKN.WA', name: 'PKN.WA' }, true],
  ['Pineapple prices jump', { symbol: 'AAPL', name: 'Apple Inc.' }, false],
  ['Nowe zasady OKI od stycznia', { symbol: 'BTC', name: 'Bitcoin' }, false],
  ['A new era for banks', { symbol: 'A', name: 'A' }, false],
])('%s', (title, asset, expected) => {
  expect(newsMatchesAsset(headline(title), asset)).toBe(expected)
})
