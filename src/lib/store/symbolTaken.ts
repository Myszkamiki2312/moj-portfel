import type { WatchlistEntry } from '@/types'

/** Why an asset cannot be saved: entries are kept by symbol, and one of another type already has it. */
export function symbolTaken(watchlist: WatchlistEntry[], symbol: string, type: WatchlistEntry['type']): string | null {
  const other = watchlist.find(entry => entry.symbol === symbol && entry.type !== type)
  return other ? `Nie można dodać: symbol ${symbol} ma już na liście ${other.name} (${other.type === 'crypto' ? 'krypto' : 'giełda'}). Na liście może być tylko jedno aktywo o danym symbolu.` : null
}
