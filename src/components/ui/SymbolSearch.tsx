'use client'
import { useEffect, useId, useRef, useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { cleanSymbol, MARKET_GROUPS, marketInstrument } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'
import { withoutAccents } from '@/lib/utils/companyName'
import { fetcher } from '@/lib/utils/fetcher'
import type { SymbolMatch } from '@/types'

const TYPE_LABELS = { stock: 'Akcja', crypto: 'Krypto' }
const MAX_OPTIONS = 8
const INSTRUMENTS: SymbolMatch[] = [...new Set(MARKET_GROUPS.flatMap(group => group.items))]
  .map(({ symbol, name }) => ({ symbol, name, type: 'stock' }))

interface SymbolSearchProps {
  onSelect: (item: SymbolMatch) => void
  label?: string
  autoFocus?: boolean
}

export default function SymbolSearch({ onSelect, label = 'Szukaj akcji, indeksów, walut i krypto', autoFocus }: SymbolSearchProps) {
  const watchlist = useStore(state => state.watchlist)
  const [query, setQuery] = useState('')
  const [remoteQuery, setRemoteQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const timer = setTimeout(() => setRemoteQuery(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])
  const { data: remote = [], isLoading } = useSWR<SymbolMatch[]>(
    remoteQuery.length > 1 ? `/api/search?q=${encodeURIComponent(remoteQuery)}` : null,
    fetcher,
    { revalidateOnFocus: false, keepPreviousData: true }
  )

  const plain = (value: string) => withoutAccents(value).toLowerCase()
  const text = plain(query.trim())
  const local: SymbolMatch[] = [...watchlist, ...(text ? INSTRUMENTS : [])]
    .filter(({ symbol, name }) => plain(symbol).includes(text) || plain(name).includes(text))
  const found = new Map([...local, ...(text.length > 1 ? remote : [])].map(item => [`${item.symbol}:${item.type}`, item]))
  // Any other symbol can be opened too, but only the user knows its type.
  const typed = cleanSymbol(withoutAccents(query))
  const searched = remoteQuery === query.trim() && !isLoading
  const fallback: SymbolMatch[] = typed && searched && !found.size
    ? (['stock', 'crypto'] as const).map(type => ({ symbol: typed, name: `Otwórz „${typed}”`, type }))
    : []
  const options = [...found.values(), ...fallback].slice(0, MAX_OPTIONS)
  const expanded = open && options.length > 0

  const choose = (option: SymbolMatch | undefined) => {
    if (!option) return
    inputRef.current?.blur()
    onSelect(fallback.includes(option) ? { ...option, name: option.symbol } : option)
    setQuery('')
    setOpen(false)
  }

  return (
    <div className="relative">
      <svg className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" />
      </svg>
      <input
        role="combobox"
        ref={inputRef}
        aria-label={label}
        autoFocus={autoFocus}
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={query}
        placeholder={label}
        onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false)
          if (!expanded) return
          if (event.key === 'Enter') choose(options[active])
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setActive((active + (event.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
          }
        }}
        className="w-full rounded-full border border-transparent bg-hover py-2.5 pl-11 pr-4 text-sm placeholder:text-muted focus:border-accent focus:bg-page focus:outline-none"
      />
      {expanded && (
        <ul id={listId} role="listbox" aria-label="Wyniki" className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-2xl border border-line bg-page py-2 shadow-lg">
          {options.map((option, index) => (
            <li
              key={`${option.symbol}:${option.type}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              // Keeps focus in the input, so blur does not close the list before the click.
              onMouseDown={event => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(option)}
              className={clsx('flex cursor-pointer items-center justify-between gap-3 px-4 py-2', index === active && 'bg-hover')}
            >
              <span className="min-w-0 truncate">{option.name}</span>
              <span className="shrink-0 text-xs text-muted">{option.symbol} · {marketInstrument(option.symbol)?.kind ?? option.exchange ?? TYPE_LABELS[option.type]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
