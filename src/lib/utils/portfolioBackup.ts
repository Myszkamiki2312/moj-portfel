import type { PortfolioCurrency, PriceAlert, Purchase, Sale, WatchlistEntry } from '@/types'
import { cleanSymbol } from '@/lib/markets'
import { isPortfolioCurrency, isQuoteCurrency } from './currency'
import { matchSales, transactionFields } from './portfolio'

export interface PortfolioBackupV1 {
  version: 1
  exportedAt: string
  baseCurrency: PortfolioCurrency
  watchlist: WatchlistEntry[]
  alerts: PriceAlert[]
}

function optionalPositiveNumber(value: unknown): number | undefined {
  if (value == null || value === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

function parsePurchases(value: unknown): Purchase[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 1000).flatMap<Purchase>(item => {
    if (typeof item !== 'object' || item === null) return []
    const raw = item as Record<string, unknown>
    const quantity = optionalPositiveNumber(raw.quantity)
    const price = optionalPositiveNumber(raw.price)
    if (quantity === undefined || price === undefined) return []
    const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) && raw.date >= '1970-01-01'
      && new Date(`${raw.date}T00:00:00Z`).toJSON()?.startsWith(raw.date) ? raw.date : undefined
    const fxToPln = optionalPositiveNumber(raw.fxToPln)
    const fee = optionalPositiveNumber(raw.fee)
    const rates = typeof raw.ratesToPln === 'object' && raw.ratesToPln !== null ? raw.ratesToPln as Record<string, unknown> : {}
    const USD = optionalPositiveNumber(rates.USD)
    const EUR = optionalPositiveNumber(rates.EUR)
    return [{
      ...(date ? { date } : {}),
      quantity,
      price,
      ...(fxToPln ? { fxToPln } : {}),
      ...(fee ? { fee } : {}),
      ...(USD || EUR ? { ratesToPln: { ...(USD ? { USD } : {}), ...(EUR ? { EUR } : {}) } } : {}),
    }]
  })
}

function parseWatchlist(value: unknown): WatchlistEntry[] {
  if (!Array.isArray(value)) throw new Error('Plik nie zawiera prawidłowej watchlisty')
  const seen = new Set<string>()

  const entries = value.flatMap<WatchlistEntry>(item => {
    if (typeof item !== 'object' || item === null) return []
    const raw = item as Record<string, unknown>
    const symbol = cleanSymbol(String(raw.symbol ?? ''))
    const type = raw.type === 'stock' || raw.type === 'crypto' ? raw.type : null
    if (!symbol || !type || seen.has(symbol)) return []
    seen.add(symbol)

    const quantity = optionalPositiveNumber(raw.quantity)
    const avgPrice = optionalPositiveNumber(raw.avgPrice)
    const purchaseFxRateToPln = optionalPositiveNumber(raw.purchaseFxRateToPln)
    const purchases = parsePurchases(raw.purchases)
    const sales = parsePurchases(raw.sales).filter((sale): sale is Sale => Boolean(sale.date))
    if (!matchSales(purchases, sales)) throw new Error(`Nieprawidłowa sprzedaż ${symbol}: więcej niż kupiono`)
    const currency = typeof raw.currency === 'string' && isQuoteCurrency(raw.currency) ? raw.currency : undefined
    const lists = Array.isArray(raw.lists)
      ? [...new Set(raw.lists.filter((list): list is string => typeof list === 'string' && list.trim() !== '').map(list => list.trim().slice(0, 30)))].slice(0, 20)
      : []
    return [{
      symbol,
      name: String(raw.name ?? symbol).slice(0, 100),
      type,
      ...(typeof raw.coinId === 'string' ? { coinId: raw.coinId.slice(0, 100) } : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...(avgPrice !== undefined ? { avgPrice } : {}),
      ...(purchaseFxRateToPln !== undefined ? { purchaseFxRateToPln } : {}),
      ...(purchases.length ? transactionFields(purchases, sales) : {}),
      ...(currency ? { currency } : {}),
      ...(lists.length ? { lists } : {}),
    }]
  })
  if (value.length > 0 && entries.length === 0) throw new Error('Plik nie zawiera żadnego prawidłowego symbolu')
  return entries
}

function parseAlerts(value: unknown): PriceAlert[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item, index) => {
    if (typeof item !== 'object' || item === null) return []
    const raw = item as Record<string, unknown>
    const symbol = cleanSymbol(String(raw.symbol ?? ''))
    const targetPrice = Number(raw.targetPrice)
    const currency = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : ''
    const direction = raw.direction === 'above' || raw.direction === 'below' ? raw.direction : null
    if (!symbol || !Number.isFinite(targetPrice) || targetPrice <= 0 || !direction) return []

    return [{
      id: typeof raw.id === 'string' ? raw.id.slice(0, 100) : `import-${Date.now()}-${index}`,
      symbol,
      targetPrice,
      ...(/^[A-Z]{3}$/.test(currency) ? { currency } : {}),
      direction,
      active: raw.active !== false,
      triggered: raw.triggered === true,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    }]
  })
}

export function createPortfolioBackup(
  watchlist: WatchlistEntry[],
  alerts: PriceAlert[],
  baseCurrency: PortfolioCurrency
): PortfolioBackupV1 {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    baseCurrency,
    watchlist,
    alerts,
  }
}

export function parsePortfolioBackup(value: unknown): PortfolioBackupV1 {
  if (typeof value !== 'object' || value === null) throw new Error('Nieprawidłowy plik JSON')
  const raw = value as Record<string, unknown>
  const watchlist = parseWatchlist(raw.watchlist)
  const baseCurrency = isPortfolioCurrency(String(raw.baseCurrency ?? ''))
    ? raw.baseCurrency as PortfolioCurrency
    : 'PLN'

  return {
    version: 1,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    baseCurrency,
    watchlist,
    alerts: parseAlerts(raw.alerts),
  }
}
