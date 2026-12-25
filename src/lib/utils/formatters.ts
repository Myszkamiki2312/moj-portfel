export function formatPrice(price: number, decimals?: number): string {
  if (!isFinite(price)) return '—'
  const size = Math.abs(price)
  // Coins worth a tiny part of a cent would lose most of their digits at six decimals.
  if (decimals === undefined && size > 0 && size < 0.01) return price.toLocaleString('pl-PL', { maximumSignificantDigits: 4 })
  const d = decimals ?? (size === 0 ? 2 : size < 1 ? 6 : size < 10 ? 4 : 2)
  return price.toLocaleString('pl-PL', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  })
}

export function formatCurrency(value: number, currency = 'USD'): string {
  if (!isFinite(value)) return '—'
  return new Intl.NumberFormat('pl-PL', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

export function formatPercent(value: number, decimals = 2): string {
  if (!isFinite(value)) return '—'
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(decimals).replace('.', ',')}%`
}

const COMPACT = new Intl.NumberFormat('pl-PL', { notation: 'compact', maximumFractionDigits: 2 })

export function formatVolume(value: number): string {
  return isFinite(value) ? COMPACT.format(value) : '—'
}

export function formatMarketCap(value: number): string {
  return formatVolume(value)
}

export function formatDate(dateStr: string): string {
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

export function formatTime(dateStr: string): string {
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return dateStr
  return d.toLocaleTimeString('pl-PL', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatRelativeTime(dateStr: string): string {
  const now = Date.now()
  const then = new Date(dateStr).getTime()
  if (isNaN(then)) return 'nieznana data'
  const diffMs = now - then
  const diffMin = Math.floor(diffMs / 60000)
  const diffHrs = Math.floor(diffMin / 60)
  const diffDays = Math.floor(diffHrs / 24)

  if (diffMin < 1) return 'przed chwilą'
  if (diffMin < 60) return `${diffMin} min temu`
  if (diffHrs < 24) return `${diffHrs} godz. temu`
  return diffDays === 1 ? '1 dzień temu' : `${diffDays} dni temu`
}

/** Today's date where the user is, as 'YYYY-MM-DD'. */
export function localDay(date = new Date()): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

/** '2026-03-05' as '5 mar 2026'. */
export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
