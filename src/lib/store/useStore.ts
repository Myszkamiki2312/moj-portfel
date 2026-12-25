'use client'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { WatchlistEntry, PriceAlert, PortfolioCurrency } from '@/types'

const DEFAULT_WATCHLIST: WatchlistEntry[] = [
  { symbol: 'BTC', name: 'Bitcoin', type: 'crypto', coinId: 'bitcoin' },
  { symbol: 'ETH', name: 'Ethereum', type: 'crypto', coinId: 'ethereum' },
  { symbol: 'SOL', name: 'Solana', type: 'crypto', coinId: 'solana' },
  { symbol: 'AAPL', name: 'Apple Inc.', type: 'stock' },
  { symbol: 'NVDA', name: 'NVIDIA Corp.', type: 'stock' },
  { symbol: 'TSLA', name: 'Tesla Inc.', type: 'stock' },
  { symbol: 'MSFT', name: 'Microsoft Corp.', type: 'stock' },
  { symbol: 'XRP', name: 'XRP', type: 'crypto', coinId: 'ripple' },
]

const STORAGE_KEY = 'bloomberg-dashboard'

type TransactionPatch = Pick<WatchlistEntry, 'purchases' | 'sales' | 'quantity' | 'avgPrice' | 'purchaseFxRateToPln' | 'currency'>

export type Section = 'market' | 'portfolio' | 'news'

interface AppStore {
  watchlist: WatchlistEntry[]
  /** The user's own lists; entries name the lists they belong to. */
  lists: string[]
  selectedSymbol: string
  selectedType: 'stock' | 'crypto'
  alerts: PriceAlert[]
  backgroundAlertIds: string[]
  pendingBackgroundAlertIds: string[]
  backgroundTriggeredIds: string[]
  baseCurrency: PortfolioCurrency
  /** The code of the user's cloud, with the content that this device last had in common with it. */
  cloud: { code: string; synced?: string } | null
  /** False once a transaction changed after the last saved copy. */
  backedUp: boolean
  /** The section shown on phones; wide screens show everything. */
  section: Section

  openSection: (section: Section) => void
  markBackedUp: () => void
  setSelectedSymbol: (symbol: string, type: 'stock' | 'crypto') => void
  createList: (name: string) => void
  deleteList: (name: string) => void
  toggleInList: (symbol: string, name: string) => void
  /** True when an entry with this symbol and type is on the list afterwards; false when another type holds the symbol. */
  addToWatchlist: (entry: WatchlistEntry) => boolean
  removeFromWatchlist: (symbol: string) => void
  updateWatchlistEntry: (asset: Pick<WatchlistEntry, 'symbol' | 'type'>, patch: TransactionPatch) => void
  setBaseCurrency: (currency: PortfolioCurrency) => void
  replacePortfolioState: (state: {
    watchlist: WatchlistEntry[]
    alerts?: PriceAlert[]
    baseCurrency?: PortfolioCurrency
  }) => void
  addAlert: (alert: Omit<PriceAlert, 'id' | 'createdAt' | 'triggered'>) => void
  removeAlert: (id: string) => void
  clearTriggeredAlerts: () => void
  triggerAlert: (id: string) => void
  holdBackgroundAlerts: (ids: string[]) => void
  releaseBackgroundAlerts: (ids: string[]) => void
  syncBackgroundAlerts: (activeIds: string[], triggeredIds: string[]) => void
  checkAlerts: (prices: Record<string, number>, currencies?: Record<string, string>) => void
}

function markBackgroundTriggers(alerts: PriceAlert[], triggeredIds: string[]): PriceAlert[] {
  const triggered = new Set(triggeredIds)
  if (!alerts.some(alert => triggered.has(alert.id) && (alert.active || !alert.triggered))) return alerts
  return alerts.map(alert => triggered.has(alert.id) ? { ...alert, active: false, triggered: true } : alert)
}

/** The saved fields that all open tabs have in common. The selected asset belongs to each tab. */
function sharedState(state: AppStore) {
  return {
    watchlist: state.watchlist,
    lists: state.lists,
    alerts: state.alerts,
    backgroundAlertIds: state.backgroundAlertIds,
    pendingBackgroundAlertIds: state.pendingBackgroundAlertIds,
    backgroundTriggeredIds: state.backgroundTriggeredIds,
    baseCurrency: state.baseCurrency,
    backedUp: state.backedUp,
    cloud: state.cloud,
  }
}

export const useStore = create<AppStore>()(
  persist(
    (set, get) => ({
      watchlist: DEFAULT_WATCHLIST,
      lists: [],
      selectedSymbol: 'BTC',
      selectedType: 'crypto',
      alerts: [],
      backgroundAlertIds: [],
      pendingBackgroundAlertIds: [],
      backgroundTriggeredIds: [],
      baseCurrency: 'PLN',
      cloud: null,
      backedUp: false,
      section: 'market',

      openSection: section => set({ section }),
      markBackedUp: () => set({ backedUp: true }),
      setSelectedSymbol: (symbol, type) => set({ selectedSymbol: symbol, selectedType: type, section: 'market' }),

      createList: name => set(s => s.lists.includes(name) ? s : { lists: [...s.lists, name] }),

      deleteList: name => set(s => ({
        lists: s.lists.filter(list => list !== name),
        watchlist: s.watchlist.map(entry => entry.lists?.includes(name) ? { ...entry, lists: entry.lists.filter(list => list !== name) } : entry),
      })),

      toggleInList: (symbol, name) => set(s => ({
        watchlist: s.watchlist.map(entry => entry.symbol !== symbol ? entry : {
          ...entry,
          lists: entry.lists?.includes(name) ? entry.lists.filter(list => list !== name) : [...(entry.lists ?? []), name],
        }),
      })),

      addToWatchlist: entry => {
        const { watchlist } = get()
        const existing = watchlist.find(w => w.symbol === entry.symbol)
        if (existing) return existing.type === entry.type
        set({ watchlist: [...watchlist, entry] })
        return true
      },

      removeFromWatchlist: symbol =>
        set(s => {
          const next = s.watchlist.filter(w => w.symbol !== symbol)
          // If the removed symbol was selected, fall back to the first remaining entry
          const newSelected = s.selectedSymbol === symbol && next.length > 0
            ? { selectedSymbol: next[0].symbol, selectedType: next[0].type }
            : {}
          return { watchlist: next, ...newSelected }
        }),

      updateWatchlistEntry: ({ symbol, type }, patch) =>
        set(s => ({
          backedUp: false,
          watchlist: s.watchlist.map(w =>
            w.symbol === symbol && w.type === type ? { ...w, ...patch } : w
          ),
        })),

      setBaseCurrency: baseCurrency => set({ baseCurrency }),

      replacePortfolioState: imported => set(state => {
        const selectedStillExists = imported.watchlist.some(entry => entry.symbol === state.selectedSymbol)
        const first = imported.watchlist[0]
        return {
          watchlist: imported.watchlist,
          lists: [...new Set(imported.watchlist.flatMap(entry => entry.lists ?? []))],
          alerts: markBackgroundTriggers(imported.alerts ?? state.alerts, state.backgroundTriggeredIds),
          baseCurrency: imported.baseCurrency ?? state.baseCurrency,
          ...(!selectedStillExists && first
            ? { selectedSymbol: first.symbol, selectedType: first.type }
            : {}),
        }
      }),

      addAlert: alert =>
        set(s => ({
          alerts: [
            ...s.alerts,
            {
              ...alert,
              id: crypto.randomUUID(),
              createdAt: new Date().toISOString(),
              triggered: false,
            },
          ],
        })),

      removeAlert: id => set(s => s.backgroundAlertIds.includes(id) || s.pendingBackgroundAlertIds.includes(id)
        ? s : { alerts: s.alerts.filter(a => a.id !== id) }),

      clearTriggeredAlerts: () => set(s => ({ alerts: s.alerts.filter(a => !a.triggered) })),

      triggerAlert: id =>
        set(s => ({
          alerts: s.alerts.map(a => (a.id === id ? { ...a, triggered: true, active: false } : a)),
        })),

      holdBackgroundAlerts: ids => set(state => ({
        pendingBackgroundAlertIds: [...new Set([...state.pendingBackgroundAlertIds, ...ids.filter(id => !state.backgroundAlertIds.includes(id))])],
      })),

      releaseBackgroundAlerts: ids => set(state => ({
        pendingBackgroundAlertIds: state.pendingBackgroundAlertIds.filter(id => !ids.includes(id)),
      })),

      syncBackgroundAlerts: (activeIds, triggeredIds) => set(state => {
        const backgroundTriggeredIds = [...new Set([...state.backgroundTriggeredIds, ...triggeredIds])]
        return {
          backgroundAlertIds: activeIds.filter(id => !backgroundTriggeredIds.includes(id)),
          pendingBackgroundAlertIds: [],
          backgroundTriggeredIds,
          alerts: markBackgroundTriggers(state.alerts, backgroundTriggeredIds),
        }
      }),

      checkAlerts: (prices, currencies) => {
        const { alerts, triggerAlert, backgroundAlertIds, pendingBackgroundAlertIds } = get()
        const managed = new Set([...backgroundAlertIds, ...pendingBackgroundAlertIds])

        // Collect all triggered alert notifications first, then request permission once
        const pendingNotifications: { title: string; body: string }[] = []

        alerts
          .filter(a => a.active && !a.triggered && !managed.has(a.id))
          .forEach(alert => {
            const price = prices[alert.symbol]
            const currency = currencies?.[alert.symbol]
            if (price == null || (alert.currency && alert.currency !== currency)) return
            const triggered =
              alert.direction === 'above' ? price >= alert.targetPrice : price <= alert.targetPrice
            if (!triggered) return

            triggerAlert(alert.id)

            const label = alert.direction === 'above' ? 'przekroczyła ▲' : 'spadła poniżej ▼'
            pendingNotifications.push({
              title: `🔔 Alert cenowy — ${alert.symbol}`,
              body: `${alert.symbol} ${label} ${alert.targetPrice.toLocaleString('pl-PL')}${currency ? ` ${currency}` : ''}`,
            })
          })

        if (pendingNotifications.length === 0) return
        if (typeof window === 'undefined' || !('Notification' in window)) return

        const send = () => {
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready.then(registration => {
              pendingNotifications.forEach(n => {
                void registration.showNotification(n.title, { body: n.body, icon: '/icon-192.png' })
              })
            }).catch(() => undefined)
            return
          }
          pendingNotifications.forEach(n => new Notification(n.title, { body: n.body, icon: '/icon-192.png' }))
        }

        if (Notification.permission === 'granted') {
          send()
        } else if (Notification.permission === 'default') {
          // Request permission once for all pending notifications
          Notification.requestPermission().then(perm => {
            if (perm === 'granted') send()
          })
        }
      },
    }),
    {
      name: STORAGE_KEY,
      partialize: state => ({
        ...sharedState(state),
        selectedSymbol: state.selectedSymbol,
        selectedType: state.selectedType,
      }),
    }
  )
)

/**
 * Takes over what another tab saved; otherwise the next change here would write this tab's old copy over it.
 * Setting the state saves it again, so equal content must change nothing: two tabs would answer each other forever.
 */
function adoptSavedState() {
  let saved: Partial<AppStore> | undefined
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')?.state
  } catch {
    return
  }
  if (!Array.isArray(saved?.watchlist)) return
  const current = useStore.getState()
  const next = sharedState({ ...current, ...saved })
  if (JSON.stringify(next) !== JSON.stringify(sharedState(current))) useStore.setState(next)
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => { if (event.key === STORAGE_KEY) adoptSavedState() })
  // A frozen page gets no storage events.
  window.addEventListener('pageshow', adoptSavedState)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') adoptSavedState() })
}
