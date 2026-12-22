import { useEffect } from 'react'
import { cleanSymbol } from '@/lib/markets'
import { useStore } from '@/lib/store/useStore'

/** Keeps the opened asset in the address, so it can be shared and the back button works. */
export function useSymbolUrl() {
  useEffect(() => {
    const { selectedSymbol, selectedType, setSelectedSymbol } = useStore.getState()
    const openFromUrl = () => {
      const params = new URLSearchParams(window.location.search)
      const symbol = cleanSymbol(params.get('symbol') ?? '')
      if (symbol) setSelectedSymbol(symbol, params.get('type') === 'crypto' ? 'crypto' : 'stock')
      // The first entry in the history has no symbol in its address.
      else setSelectedSymbol(selectedSymbol, selectedType)
    }
    openFromUrl()

    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.selectedSymbol === previous.selectedSymbol && state.selectedType === previous.selectedType) return
      const params = new URLSearchParams(window.location.search)
      // Already there when the change came from the back or forward button.
      if (params.get('symbol') === state.selectedSymbol && params.get('type') === state.selectedType) return
      if (!params.has('symbol') && state.selectedSymbol === selectedSymbol && state.selectedType === selectedType) return
      params.set('symbol', state.selectedSymbol)
      params.set('type', state.selectedType)
      window.history.pushState(null, '', `?${params}`)
    })
    window.addEventListener('popstate', openFromUrl)
    return () => {
      unsubscribe()
      window.removeEventListener('popstate', openFromUrl)
    }
  }, [])
}
