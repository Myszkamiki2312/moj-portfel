import type { AssetPrice, MarketSummary } from '@/types'

// SPDR sector ETFs stand in for the US sectors they track.
const SECTOR_ETFS = [
  { symbol: 'XLK', name: 'Technologia' },
  { symbol: 'XLE', name: 'Energia' },
  { symbol: 'XLF', name: 'Finanse' },
  { symbol: 'XLV', name: 'Ochrona zdrowia' },
  { symbol: 'XLI', name: 'Przemysł' },
]

export const SECTOR_SYMBOLS = SECTOR_ETFS.map(({ symbol }) => ({ symbol, type: 'stock' as const }))

const SECTOR_SYMBOL_SET = new Set(SECTOR_ETFS.map(({ symbol }) => symbol))

export function isSectorQuote(price: AssetPrice): boolean {
  return SECTOR_SYMBOL_SET.has(price.symbol)
}

/** Sector moves from real quotes only; a sector without one is left out. */
export function sectorPerformance(prices: AssetPrice[]): MarketSummary['sectors'] {
  const usable = prices.filter(price => price.quality !== 'demo' && Number.isFinite(price.changePercent24h))
  const sectors = SECTOR_ETFS.flatMap(({ symbol, name }) => {
    const quote = usable.find(price => price.symbol === symbol)
    return quote ? [{ name, performance: quote.changePercent24h, basis: `ETF ${symbol}` }] : []
  })

  const crypto = usable.filter(price => price.type === 'crypto')
  if (crypto.length > 0) {
    sectors.push({
      name: 'Krypto',
      performance: crypto.reduce((sum, price) => sum + price.changePercent24h, 0) / crypto.length,
      basis: `Średnia: ${crypto.map(price => price.symbol).join(', ')}`,
    })
  }
  return sectors
}
