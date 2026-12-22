import type { NewsItem, WatchlistEntry } from '@/types'

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Headlines say "Apple", not "AAPL" or "Apple Inc.", so match the first word of
 * the display name. A trailing vowel is dropped to cover Polish inflection
 * ("Tesla" / "Tesli"). The ticker itself only counts as a whole uppercase word.
 */
export function newsMatchesAsset(item: NewsItem, { symbol, name }: Pick<WatchlistEntry, 'symbol' | 'name'>): boolean {
  const text = `${item.title} ${item.summary}`
  const ticker = symbol.split('.')[0]
  if (ticker.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(ticker)}(?![\\p{L}\\p{N}])`, 'u').test(text)) return true

  const word = name.split(/\s+/)[0]
  if (word.length < 3 || word === symbol) return false
  const stem = word.length >= 5 ? word.replace(/[aeiouy]$/i, '') : word
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(stem)}`, 'iu').test(text)
}
