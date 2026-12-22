import type { Metadata, Viewport } from 'next'
import { JetBrains_Mono } from 'next/font/google'
import './globals.css'

// Served from our own origin: the CSP does not allow Google's stylesheet.
const mono = JetBrains_Mono({ subsets: ['latin', 'latin-ext'], variable: '--font-mono' })

export const metadata: Metadata = {
  title: 'Terminal Rynkowy — dashboard finansowy',
  description: 'Dashboard finansowy w stylu terminala — akcje, krypto, wiadomości, kalendarz ekonomiczny.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' },
}

export const viewport: Viewport = {
  themeColor: '#080808',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The page may switch density from the saved preference before hydration ends.
    <html suppressHydrationWarning lang="pl" className={mono.variable} data-density="comfortable">
      <body className="bg-terminal-bg text-terminal-text font-mono antialiased">
        <div className="scanline" aria-hidden="true" />
        {children}
      </body>
    </html>
  )
}
