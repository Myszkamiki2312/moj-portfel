'use client'
import { useEffect, useRef } from 'react'
import { clsx } from 'clsx'
import SectionTabs from '@/components/ui/SectionTabs'
import { useStore, type Section } from '@/lib/store/useStore'
import { useSymbolUrl } from '@/lib/hooks/useSymbolUrl'
import dynamic from 'next/dynamic'
import Header from '@/components/ui/Header'
import ErrorBoundary from '@/components/ui/ErrorBoundary'
import MarketStrip from '@/components/market/MarketStrip'

const Watchlist = dynamic(() => import('@/components/watchlist/Watchlist'), { ssr: false })
const CandlestickChart = dynamic(() => import('@/components/chart/CandlestickChart'), { ssr: false, loading: () => <div className="h-[560px]" /> })

const AssetDetails = dynamic(() => import('@/components/asset/AssetDetails'), { ssr: false })
const MarketMovers = dynamic(() => import('@/components/market/MarketMovers'), { ssr: false })
const EarningsCalendar = dynamic(() => import('@/components/market/EarningsCalendar'), { ssr: false })
const NewsPanel = dynamic(() => import('@/components/news/NewsPanel'), { ssr: false })
const EconomicCalendar = dynamic(() => import('@/components/calendar/EconomicCalendar'), { ssr: false })
const PriceAlerts = dynamic(() => import('@/components/alerts/PriceAlerts'), { ssr: false })
const AIMarketSummary = dynamic(() => import('@/components/ai/AIMarketSummary'), { ssr: false })
const MarketScreener = dynamic(() => import('@/components/screener/MarketScreener'), { ssr: false })
const MarketOverview = dynamic(() => import('@/components/market/MarketOverview'), { ssr: false })

// Below `lg` both columns dissolve into one list.
const COLUMN = 'flex min-w-0 flex-col gap-6 max-lg:contents'

export default function DashboardPage() {
  useSymbolUrl()
  const section = useStore(state => state.section)
  // Phones show one section at a time; hidden ones stay mounted, because alerts are checked there.
  const inSection = (id: Section) => clsx(section !== id && 'max-lg:hidden')

  const shown = useRef(section)
  useEffect(() => {
    if (shown.current === section) return
    shown.current = section
    if (window.matchMedia('(max-width: 1023px)').matches) window.scrollTo(0, 0)
  }, [section])

  return (
    <>
      {/* Not in the metadata of the layout: Next puts that in place late, over the name of the opened asset. */}
      <title>Mój Portfel — notowania i inwestycje</title>
      <Header />
      <main className="mx-auto flex max-w-[1240px] flex-col gap-6 px-4 py-5 max-lg:pb-24">
        <div className={inSection('market')}><ErrorBoundary label="Rynki"><MarketStrip /></ErrorBoundary></div>
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className={COLUMN}>
            <div className={inSection('market')}><ErrorBoundary label="Wykres"><CandlestickChart /></ErrorBoundary></div>
            <div className={inSection('market')}><ErrorBoundary label="Dane spółki"><AssetDetails /></ErrorBoundary></div>
            <div className={inSection('news')}><ErrorBoundary label="Wiadomości"><NewsPanel /></ErrorBoundary></div>
            <div className={inSection('market')}><ErrorBoundary label="Ruchy na rynku"><MarketMovers /></ErrorBoundary></div>
            <div className={inSection('market')}><ErrorBoundary label="Porównanie"><MarketScreener /></ErrorBoundary></div>
            <div className={`max-lg:order-1 ${inSection('news')}`}><ErrorBoundary label="Kalendarz"><EconomicCalendar /></ErrorBoundary></div>
          </div>
          <div className={COLUMN}>
            <div className={inSection('portfolio')}><ErrorBoundary label="Portfel"><Watchlist /></ErrorBoundary></div>
            <div className={inSection('portfolio')}><ErrorBoundary label="Alerty"><PriceAlerts /></ErrorBoundary></div>
            <div className={inSection('news')}><ErrorBoundary label="Wyniki spółek"><EarningsCalendar /></ErrorBoundary></div>
            <div className={inSection('news')}><ErrorBoundary label="Podsumowanie"><AIMarketSummary /></ErrorBoundary></div>
            <div className={inSection('market')}><ErrorBoundary label="Rynek krypto"><MarketOverview /></ErrorBoundary></div>
          </div>
        </div>
      </main>
      <SectionTabs />
    </>
  )
}
