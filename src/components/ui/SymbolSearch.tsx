'use client'
import { useId, useState } from 'react'
import useSWR from 'swr'
import { clsx } from 'clsx'
import { useStore } from '@/lib/store/useStore'
import type { ScreenerItem, WatchlistEntry } from '@/types'

type Option = Pick<WatchlistEntry, 'symbol' | 'name' | 'type'>

const TYPE_LABELS = { stock: 'Akcja', crypto: 'Krypto' }

const fetcher = async (url: string) => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

export default function SymbolSearch() {
  const watchlist = useStore(state => state.watchlist)
  const setSelectedSymbol = useStore(state => state.setSelectedSymbol)
  // Same key as the screener -- SWR shares one request.
  const { data: screener = [] } = useSWR<ScreenerItem[]>('/api/screener', fetcher, { revalidateOnFocus: false })
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()

  const known = new Map<string, Option>([...screener, ...watchlist].map(({ symbol, name, type }) => [`${symbol}:${type}`, { symbol, name, type }]))
  const text = query.trim().toLowerCase()
  const matches = [...known.values()]
    .filter(option => option.symbol.toLowerCase().includes(text) || option.name.toLowerCase().includes(text))
    .slice(0, 6)
  // Same rules as the prices API. Any other symbol can be opened too, but only the user knows its type.
  const typed = query.replace(/[^A-Z0-9.\-]/gi, '').toUpperCase().slice(0, 12)
  const unknown = typed
    ? (['stock', 'crypto'] as const).filter(type => !known.has(`${typed}:${type}`)).map(type => ({ symbol: typed, name: `Otwórz „${typed}”`, type }))
    : []
  const options = [...matches, ...unknown]
  const expanded = open && options.length > 0

  const choose = (option: Option | undefined) => {
    if (!option) return
    setSelectedSymbol(option.symbol, option.type)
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
        aria-label="Szukaj akcji lub kryptowaluty"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded ? `${listId}-${active}` : undefined}
        autoComplete="off"
        value={query}
        placeholder="Szukaj akcji i krypto"
        onChange={event => { setQuery(event.target.value); setActive(0); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={event => {
          if (event.key === 'Escape') setOpen(false)
          if (!expanded) return
          if (event.key === 'Enter') { choose(options[active]); event.currentTarget.blur() }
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
              <span className="shrink-0 text-xs text-muted">{option.symbol} · {TYPE_LABELS[option.type]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
