import type { NewsItem, WatchlistEntry } from '@/types'
import { withoutAccents } from './companyName'

const GENERIC_WORDS = new Set(['bank', 'grupa', 'group', 'the', 'first', 'american', 'general', 'new'])

/** The part of a company name that headlines use. Common or very short first words need the next one too. */
export function nameKeyword(name: string): string {
  const words = name.split(/\s+/)
  return words.slice(0, words[0].length < 3 || GENERIC_WORDS.has(words[0].toLowerCase()) ? 2 : 1).join(' ')
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Headlines say "Apple", not "AAPL" or "Apple Inc.", so match the first word of
 * the display name. A trailing vowel is dropped to cover Polish inflection
 * ("Tesla" / "Tesli"). The ticker itself only counts as a whole uppercase word.
 */
export function newsMatchesAsset(item: NewsItem, { symbol, name }: Pick<WatchlistEntry, 'symbol' | 'name'>): boolean {
  const text = withoutAccents(`${item.title} ${item.summary}`)
  const ticker = symbol.split('.')[0]
  if (ticker.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(ticker)}(?![\\p{L}\\p{N}])`, 'u').test(text)) return true

  const word = withoutAccents(nameKeyword(name))
  if (word.length < 3 || word === symbol) return false
  const stem = word.length >= 5 ? word.replace(/[aeiouy]$/i, '') : word
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(stem)}`, 'iu').test(text)
}

/** Several lists as one, newest first, without repeated headlines. */
export function mergeNews(...lists: NewsItem[][]): NewsItem[] {
  const byTitle = new Map(lists.flat().map(item => [item.title.trim().toLowerCase(), item]))
  return [...byTitle.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
}
