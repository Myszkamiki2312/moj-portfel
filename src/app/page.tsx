'use client'
import dynamic from 'next/dynamic'
import Header from '@/components/ui/Header'
import ErrorBoundary from '@/components/ui/ErrorBoundary'
import MarketStrip from '@/components/market/MarketStrip'

const Watchlist = dynamic(() => import('@/components/watchlist/Watchlist'), { ssr: false })
const CandlestickChart = dynamic(() => import('@/components/chart/CandlestickChart'), { ssr: false, loading: () => <div className="h-[560px]" /> })
const NewsPanel = dynamic(() => import('@/components/news/NewsPanel'), { ssr: false })
const EconomicCalendar = dynamic(() => import('@/components/calendar/EconomicCalendar'), { ssr: false })
const PriceAlerts = dynamic(() => import('@/components/alerts/PriceAlerts'), { ssr: false })
const AIMarketSummary = dynamic(() => import('@/components/ai/AIMarketSummary'), { ssr: false })
const MarketScreener = dynamic(() => import('@/components/screener/MarketScreener'), { ssr: false })
const MarketOverview = dynamic(() => import('@/components/market/MarketOverview'), { ssr: false })

// Below `lg` both columns dissolve into one list, and `order` puts the watchlist right under the chart.
const COLUMN = 'flex min-w-0 flex-col gap-6 max-lg:contents'

export default function DashboardPage() {
  return (
    <>
      <Header />
      <main className="mx-auto flex max-w-[1240px] flex-col gap-6 px-4 py-5">
        <ErrorBoundary label="Rynki"><MarketStrip /></ErrorBoundary>
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div className={COLUMN}>
            <div className="max-lg:order-1"><ErrorBoundary label="Wykres"><CandlestickChart /></ErrorBoundary></div>
            <div className="max-lg:order-4"><ErrorBoundary label="Wiadomości"><NewsPanel /></ErrorBoundary></div>
            <div className="max-lg:order-5"><ErrorBoundary label="Porównanie"><MarketScreener /></ErrorBoundary></div>
            <div className="max-lg:order-6"><ErrorBoundary label="Kalendarz"><EconomicCalendar /></ErrorBoundary></div>
          </div>
          <div className={COLUMN}>
            <div className="max-lg:order-2"><ErrorBoundary label="Obserwowane"><Watchlist /></ErrorBoundary></div>
            <div className="max-lg:order-3"><ErrorBoundary label="Alerty"><PriceAlerts /></ErrorBoundary></div>
            <div className="max-lg:order-7"><ErrorBoundary label="Podsumowanie"><AIMarketSummary /></ErrorBoundary></div>
            <div className="max-lg:order-8"><ErrorBoundary label="Rynek krypto"><MarketOverview /></ErrorBoundary></div>
          </div>
        </div>
      </main>
    </>
  )
}
