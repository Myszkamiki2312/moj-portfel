import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'

const sans = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-sans' })

export const metadata: Metadata = {
  title: 'Terminal Rynkowy — dashboard finansowy',
  description: 'Prosty dashboard finansowy — akcje, krypto, wiadomości, kalendarz ekonomiczny.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon-192.png' },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#17181b' },
  ],
}

// Runs before the first paint, so a dark page never flashes white.
const THEME_SCRIPT = `try{var t=localStorage.getItem('theme')}catch(e){}
document.documentElement.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script above sets data-theme before hydration.
    <html lang="pl" className={sans.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body>{children}</body>
    </html>
  )
}
